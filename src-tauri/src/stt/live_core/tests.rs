//! The run against a simulated server and clock. Every speech block carries its own number and
//! the server "transcribes" a block as the word `w<number>`, so the transcript shows exactly which
//! audio was written: it must be every speech block once, in order. The server keeps a log of
//! what each session was sent, so the tests can also check that no block went out twice.

use super::*;
use std::collections::VecDeque;

fn ms(v: u64) -> Duration {
    Duration::from_millis(v)
}

fn secs(v: u64) -> Duration {
    Duration::from_secs(v)
}

// ---- audio ---------------------------------------------------------------------------------------

#[derive(Clone, Copy, Debug, PartialEq)]
enum Kind {
    Quiet,
    Speech,
    /// Loud to our own detector, but the server hears no words in it.
    Noise,
}

#[derive(Clone, Copy, Debug)]
struct A {
    id: u32,
    kind: Kind,
    level: f32,
}

/// Deterministic pseudo-random numbers.
struct Lcg(u64);

impl Lcg {
    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_mul(6_364_136_223_846_793_005).wrapping_add(1_442_695_040_888_963_407);
        self.0 >> 33
    }

    fn range(&mut self, lo: u64, hi: u64) -> u64 {
        lo + self.next() % (hi - lo + 1)
    }
}

fn add(v: &mut Vec<A>, kind: Kind, n: usize, level: f32) {
    for _ in 0..n {
        let id = v.len() as u32;
        v.push(A { id, kind, level });
    }
}

/// A second of quiet, then phrases of 0.5–5 s with pauses of 0.2–1.2 s and now and then a longer
/// one, for about `minutes` minutes.
fn natural(minutes: u64, seed: u64) -> Vec<A> {
    let mut r = Lcg(seed);
    let total = (minutes * 600) as usize;
    let mut v = Vec::new();
    add(&mut v, Kind::Quiet, 10, 0.002);
    while v.len() < total {
        let n = r.range(5, 50) as usize;
        for _ in 0..n {
            let level = 0.05 + r.range(0, 100) as f32 / 400.0;
            add(&mut v, Kind::Speech, 1, level);
        }
        let pause = if r.range(0, 9) == 0 { r.range(10, 25) } else { r.range(2, 12) };
        add(&mut v, Kind::Quiet, pause as usize, 0.002);
    }
    v
}

fn token(id: u32) -> String {
    format!("w{id}")
}

fn expected(audio: &[A]) -> Vec<String> {
    audio.iter().filter(|a| a.kind == Kind::Speech).map(|a| token(a.id)).collect()
}

// ---- the simulated server ------------------------------------------------------------------------

#[derive(Clone)]
struct Server {
    /// Finished turns carry `endOffset`.
    offsets: bool,
    /// How long a finished turn takes to arrive.
    latency: Duration,
    /// Quiet blocks that end a turn.
    vad_quiet: usize,
    /// A turn is finished after this many speech blocks anyway.
    max_turn: usize,
    /// The server ends a connection after this long.
    limit: Duration,
    /// The open connection drops at these times.
    drops: Vec<Duration>,
    /// At this time the open connection gets a GoAway with this time left.
    go_away: Option<(Duration, Duration)>,
    /// This session stops answering from this time on.
    stall: Option<(usize, Duration)>,
    /// This session's last turn (the one finished by `audioStreamEnd`) takes this long.
    slow_end: Option<(usize, Duration)>,
    /// Outcomes of the connection attempts, in order; then they succeed.
    connects: VecDeque<Result<(), Failure>>,
    connect_delay: Duration,
    /// The live text shows only the last this many words of the turn.
    interim_window: Option<usize>,
    /// The live text starts over after this many words, without a finished turn.
    interim_reset: Option<usize>,
    /// With `interim_reset`: a finished turn holds only the words since the last start-over.
    final_last_part: bool,
}

impl Default for Server {
    fn default() -> Self {
        Self {
            offsets: true,
            latency: ms(400),
            vad_quiet: 6,
            max_turn: 150,
            limit: secs(600),
            drops: Vec::new(),
            go_away: None,
            stall: None,
            slow_end: None,
            connects: VecDeque::new(),
            connect_delay: ms(300),
            interim_window: None,
            interim_reset: None,
            final_last_part: false,
        }
    }
}

/// What the server saw of one session.
#[derive(Debug, Default)]
struct Log {
    key: usize,
    opened: Duration,
    ended: Option<Duration>,
    closed: Option<Duration>,
    received: Vec<u32>,
    dropped: bool,
    hit_limit: bool,
}

struct Conn {
    idx: usize,
    opened: Duration,
    samples: u64,
    turn: Vec<u32>,
    /// Where the live text starts in `turn` (after a start-over).
    live_from: usize,
    turn_end: f64,
    quiet: usize,
    /// Messages in the order they were made; each goes out once due, never before the one
    /// ahead of it.
    outbox: VecDeque<(Duration, ServerMsg)>,
    kill_at: Duration,
    go_away_sent: bool,
    dead: bool,
}

enum Item {
    Block(usize),
    Pause,
}

struct Sim {
    now: Duration,
    audio: Vec<A>,
    timeline: Vec<(Duration, Item)>,
    next_item: usize,
    end_at: Duration,
    ended: bool,
    srv: Server,
    conn: Option<Conn>,
    logs: Vec<Log>,
    events: Vec<(Duration, Event)>,
    connect_log: Vec<(Duration, usize, bool)>,
    deadline: Duration,
}

impl Sim {
    /// The microphone: a block every 100 ms; `pauses` are (block index, length) pairs.
    fn mic(audio: Vec<A>, pauses: &[(usize, Duration)], srv: Server) -> Self {
        let mut timeline = Vec::new();
        let mut shift = Duration::ZERO;
        for i in 0..audio.len() {
            if let Some(&(_, d)) = pauses.iter().find(|p| p.0 == i) {
                timeline.push((ms(100 * i as u64) + shift, Item::Pause));
                shift += d;
            }
            timeline.push((ms(100 * (i as u64 + 1)) + shift, Item::Block(i)));
        }
        Self::new(audio, timeline, srv)
    }

    /// A file fed at `every` per block.
    fn file(audio: Vec<A>, every: Duration, srv: Server) -> Self {
        let timeline = (0..audio.len()).map(|i| (every * (i as u32 + 1), Item::Block(i))).collect();
        Self::new(audio, timeline, srv)
    }

    fn new(audio: Vec<A>, timeline: Vec<(Duration, Item)>, srv: Server) -> Self {
        let end_at = timeline.last().map_or(Duration::ZERO, |t| t.0) + ms(100);
        Self {
            now: Duration::ZERO,
            audio,
            timeline,
            next_item: 0,
            end_at,
            ended: false,
            srv,
            conn: None,
            logs: Vec::new(),
            events: Vec::new(),
            connect_log: Vec::new(),
            deadline: end_at + secs(1_800),
        }
    }

    fn run(&mut self, keys: usize, max_speed: f64) -> Outcome {
        let mut core = Core::new(Options { keys, max_speed, live_input: true });
        core.run(self)
    }

    fn guard(&self) {
        assert!(self.now < self.deadline, "the run did not end");
    }

    fn block(&self, i: usize) -> Block {
        let a = self.audio[i];
        let mut pcm = vec![0i16; BLOCK];
        pcm[0] = a.id as i16;
        pcm[1] = match a.kind {
            Kind::Speech => 0,
            Kind::Quiet => 1,
            Kind::Noise => 2,
        };
        Block { pcm, quiet: a.kind == Kind::Quiet, level: a.level }
    }

    fn finish_turn(c: &mut Conn, due: Duration, offsets: bool, last_part: bool) {
        if c.turn.is_empty() {
            return;
        }
        let from = if last_part { c.live_from } else { 0 };
        c.live_from = 0;
        let text = c.turn[from..].iter().map(|&id| token(id)).collect::<Vec<_>>().join(" ");
        let end = offsets.then_some(c.turn_end);
        c.outbox.push_back((due, ServerMsg::Final { text, end }));
        c.turn.clear();
    }

    // ---- checks ----

    fn sent(&self) -> Vec<u32> {
        self.logs.iter().flat_map(|l| l.received.iter().copied()).collect()
    }

    /// Speech blocks that went to more than one session.
    fn resent(&self) -> Vec<u32> {
        let mut seen = std::collections::HashSet::new();
        let mut twice = Vec::new();
        for id in self.sent() {
            if !seen.insert(id) && self.audio[id as usize].kind == Kind::Speech {
                twice.push(id);
            }
        }
        twice
    }

    /// Every speech block went to exactly one session, and no block went out twice.
    fn assert_sent_once(&self) {
        let sent = self.sent();
        if let Some(w) = sent.windows(2).find(|w| w[0] >= w[1]) {
            panic!("block {} was sent again after {}", w[1], w[0]);
        }
        let speech: Vec<u32> = self.audio.iter().filter(|a| a.kind == Kind::Speech).map(|a| a.id).collect();
        let sent_speech: Vec<u32> =
            sent.into_iter().filter(|&id| self.audio[id as usize].kind == Kind::Speech).collect();
        assert_eq!(sent_speech, speech, "speech blocks were not sent");
    }

    /// The transcript is every speech block once, in order.
    fn assert_text(&self, out: &Outcome) {
        let got: Vec<String> = out.text.split_whitespace().map(String::from).collect();
        let want = expected(&self.audio);
        if got != want {
            let i = got.iter().zip(&want).position(|(a, b)| a != b).unwrap_or(got.len().min(want.len()));
            let from = i.saturating_sub(5);
            panic!(
                "transcript differs at word {i} (got {} words, want {}):\n got: {:?}\nwant: {:?}",
                got.len(),
                want.len(),
                &got[from..(i + 6).min(got.len())],
                &want[from..(i + 6).min(want.len())],
            );
        }
    }

    /// Like [`Sim::assert_text`], but a word written twice in a row is let through (a seam
    /// without offsets where one word was sent again: a single repeated word is not removed, as
    /// it may be said twice). Returns how many there were. No word may be missing.
    fn assert_text_but_single_repeats(&self, out: &Outcome) -> usize {
        let mut got: Vec<String> = out.text.split_whitespace().map(String::from).collect();
        let before = got.len();
        got.dedup();
        let mut stripped = out.clone();
        stripped.text = got.join(" ");
        self.assert_text(&stripped);
        before - got.len()
    }

    /// No session reached the server's limit or a session age past the hard point.
    fn assert_within_limits(&self) {
        for (i, l) in self.logs.iter().enumerate() {
            assert!(!l.hit_limit, "session {i} ran into the server's limit");
            let end = l.ended.or(l.closed).expect("session never ended");
            assert!(end - l.opened <= HARD_AGE + secs(2), "session {i} lasted {:?}", end - l.opened);
            let audio = ms(100 * l.received.len() as u64);
            assert!(audio <= HARD_AGE + secs(2), "session {i} got {audio:?} of audio");
        }
    }

    /// What the live view shows after each event (written words, then the live text): a word
    /// once shown must stay shown.
    fn assert_live_text_never_drops_words(&self) {
        let mut written = String::new();
        let mut live = String::new();
        let mut seen = std::collections::HashSet::new();
        for (t, e) in &self.events {
            match e {
                Event::Interim(text) => live = text.clone(),
                Event::Final { text, .. } => {
                    written.push(' ');
                    written.push_str(text);
                }
                _ => continue,
            }
            let now: std::collections::HashSet<&str> = written.split_whitespace().chain(live.split_whitespace()).collect();
            // An empty live text between a finished turn and the next one shows for no time.
            if live.is_empty() && matches!(e, Event::Interim(_)) {
                continue;
            }
            if let Some(w) = seen.iter().find(|w: &&String| !now.contains(w.as_str())) {
                panic!("at {t:?} the shown word {w} disappeared");
            }
            seen.extend(now.into_iter().map(String::from));
        }
    }

    fn states(&self, state: &str) -> usize {
        self.events.iter().filter(|(_, e)| matches!(e, Event::State { state: s, .. } if *s == state)).count()
    }
}

impl Io for Sim {
    fn now(&self) -> Duration {
        self.now
    }

    fn sleep(&mut self, d: Duration) {
        self.now += d;
        self.guard();
    }

    fn cancelled(&self) -> bool {
        false
    }

    fn input(&mut self, wait: bool) -> Option<Input> {
        let mut wait = wait;
        loop {
            match self.timeline.get(self.next_item) {
                Some((t, item)) if *t <= self.now => {
                    self.next_item += 1;
                    return Some(match item {
                        Item::Block(i) => Input::Block(self.block(*i)),
                        Item::Pause => Input::Pause,
                    });
                }
                None if !self.ended && self.end_at <= self.now => {
                    self.ended = true;
                    return Some(Input::End);
                }
                _ => {}
            }
            if !wait {
                return None;
            }
            self.now += TICK;
            self.guard();
            wait = false;
        }
    }

    fn connect(&mut self, key: usize) -> Result<(), Failure> {
        self.now += self.srv.connect_delay;
        let r = self.srv.connects.pop_front().unwrap_or(Ok(()));
        self.connect_log.push((self.now, key, r.is_ok()));
        r?;
        assert!(self.conn.is_none(), "two sessions at once");
        // A drop hits the connection open at the time.
        let now = self.now;
        self.srv.drops.retain(|&t| t > now);
        let idx = self.logs.len();
        self.logs.push(Log { key, opened: self.now, ..Default::default() });
        self.conn = Some(Conn {
            idx,
            opened: self.now,
            samples: 0,
            turn: Vec::new(),
            live_from: 0,
            turn_end: 0.0,
            quiet: 0,
            outbox: VecDeque::new(),
            kill_at: self.now + self.srv.limit,
            go_away_sent: false,
            dead: false,
        });
        Ok(())
    }

    fn send_audio(&mut self, pcm: &[i16]) -> Result<(), Failure> {
        let now = self.now;
        let srv = self.srv.clone();
        let c = self.conn.as_mut().expect("audio sent with no session");
        if c.dead {
            return Err(Failure::Retry("broken pipe".into()));
        }
        let log = &mut self.logs[c.idx];
        assert!(log.ended.is_none(), "audio sent after audioStreamEnd");
        let id = pcm[0] as u32;
        log.received.push(id);
        c.samples += pcm.len() as u64;
        if srv.stall.is_some_and(|(i, t)| i == c.idx && now >= t) {
            return Ok(());
        }
        if pcm[1] == 0 {
            c.turn.push(id);
            c.turn_end = c.samples as f64 / RATE as f64;
            c.quiet = 0;
            if srv.interim_reset.is_some_and(|n| c.turn.len() - c.live_from > n) {
                c.live_from = c.turn.len() - 1;
            }
            let live = &c.turn[c.live_from..];
            let live = &live[live.len().saturating_sub(srv.interim_window.unwrap_or(usize::MAX))..];
            let text = live.iter().map(|&id| token(id)).collect::<Vec<_>>().join(" ");
            c.outbox.push_back((now + ms(50), ServerMsg::Interim(text)));
            if c.turn.len() >= srv.max_turn {
                Self::finish_turn(c, now + srv.latency, srv.offsets, srv.final_last_part);
            }
        } else {
            c.quiet += 1;
            if c.quiet >= srv.vad_quiet {
                Self::finish_turn(c, now + srv.latency, srv.offsets, srv.final_last_part);
            }
        }
        Ok(())
    }

    fn send_end(&mut self) -> Result<(), Failure> {
        let now = self.now;
        let srv = self.srv.clone();
        let c = self.conn.as_mut().expect("end sent with no session");
        if c.dead {
            return Err(Failure::Retry("broken pipe".into()));
        }
        self.logs[c.idx].ended = Some(now);
        if srv.stall.is_some_and(|(i, t)| i == c.idx && now >= t) {
            return Ok(());
        }
        let latency = match srv.slow_end {
            Some((i, d)) if i == c.idx => d,
            _ => srv.latency,
        };
        Self::finish_turn(c, now + latency, srv.offsets, srv.final_last_part);
        Ok(())
    }

    fn read(&mut self) -> Result<Option<ServerMsg>, Failure> {
        self.guard();
        let now = self.now;
        let c = self.conn.as_mut().expect("read with no session");
        if c.dead {
            return Err(Failure::Retry("closed".into()));
        }
        if self.srv.drops.first().is_some_and(|&t| t <= now) {
            self.srv.drops.remove(0);
            c.dead = true;
            self.logs[c.idx].dropped = true;
            return Err(Failure::Retry("connection reset".into()));
        }
        if now >= c.kill_at {
            c.dead = true;
            self.logs[c.idx].dropped = true;
            self.logs[c.idx].hit_limit = now >= c.opened + self.srv.limit;
            return Err(Failure::Retry("session limit".into()));
        }
        if let Some((t, left)) = self.srv.go_away
            && !c.go_away_sent
            && now >= t
            && c.opened <= t
        {
            c.go_away_sent = true;
            c.kill_at = c.kill_at.min(t + left);
            return Ok(Some(ServerMsg::GoAway(Some(left))));
        }
        if c.outbox.front().is_some_and(|(due, _)| *due <= now) {
            return Ok(c.outbox.pop_front().map(|(_, m)| m));
        }
        self.now += TICK;
        Ok(None)
    }

    fn close(&mut self) {
        if let Some(c) = self.conn.take() {
            self.logs[c.idx].closed = Some(self.now);
        }
    }

    fn emit(&mut self, ev: Event) {
        self.events.push((self.now, ev));
    }
}

// ---- several sessions ----------------------------------------------------------------------------

#[test]
fn several_sessions_rotate_at_pauses() {
    let mut sim = Sim::mic(natural(28, 1), &[], Server::default());
    let out = sim.run(1, 2.0);
    sim.assert_text(&out);
    sim.assert_sent_once();
    sim.assert_within_limits();
    assert!(out.failure.is_none(), "{:?}", out.failure);
    assert!(sim.logs.len() >= 4, "{} sessions", sim.logs.len());
    assert_eq!(sim.states("rotating"), sim.logs.len() - 1);
    for (i, l) in sim.logs.iter().enumerate().take(sim.logs.len() - 1) {
        let age = l.ended.unwrap() - l.opened;
        assert!(age >= ROTATE_AFTER && age <= HARD_AGE, "session {i} ended at {age:?}");
        // Cut at a pause: the last blocks it got are quiet.
        let tail: Vec<Kind> = l.received.iter().rev().take(2).map(|&id| sim.audio[id as usize].kind).collect();
        assert_eq!(tail, [Kind::Quiet, Kind::Quiet], "session {i} was not cut at a pause");
        assert!(!l.dropped);
    }
}

#[test]
fn several_sessions_without_offsets() {
    let srv = Server { offsets: false, ..Default::default() };
    let mut sim = Sim::mic(natural(20, 2), &[], srv);
    let out = sim.run(1, 2.0);
    sim.assert_text(&out);
    sim.assert_sent_once();
    sim.assert_within_limits();
    assert!(sim.logs.len() >= 3);
    assert!(out.failure.is_none(), "{:?}", out.failure);
}

#[test]
fn a_file_sent_fast_rotates_by_its_audio() {
    let mut sim = Sim::file(natural(22, 3), ms(25), Server::default());
    let out = sim.run(1, 6.0);
    sim.assert_text(&out);
    sim.assert_sent_once();
    sim.assert_within_limits();
    assert!(sim.logs.len() >= 3, "{} sessions", sim.logs.len());
    // Four times real time: each session lasts well under three minutes of wall time.
    for l in &sim.logs {
        assert!(l.closed.unwrap() - l.opened < secs(170));
    }
}

// ---- a forced cut --------------------------------------------------------------------------------

#[test]
fn nonstop_speech_is_cut_at_its_quietest_moment() {
    let mut audio = Vec::new();
    add(&mut audio, Kind::Quiet, 10, 0.002);
    for i in 0..6_600 {
        // A dip every 13 blocks, so every 1.5 s window holds one.
        add(&mut audio, Kind::Speech, 1, if i % 13 == 6 { 0.03 } else { 0.2 });
    }
    add(&mut audio, Kind::Quiet, 10, 0.002);
    let mut sim = Sim::mic(audio, &[], Server::default());
    let out = sim.run(1, 2.0);
    sim.assert_text(&out);
    sim.assert_sent_once();
    sim.assert_within_limits();
    assert_eq!(sim.logs.len(), 2);
    let first = &sim.logs[0];
    let age = first.ended.unwrap() - first.opened;
    assert!(age >= HARD_AGE - FORCE_WINDOW && age <= HARD_AGE + secs(1), "cut at {age:?}");
    let last = *first.received.last().unwrap();
    assert_eq!(sim.audio[last as usize].level, 0.03, "not cut at the quietest block");
}

// ---- failures ------------------------------------------------------------------------------------

/// Index of a speech block in the middle of a phrase near `around`.
fn mid_phrase(audio: &[A], around: usize) -> usize {
    (around..audio.len())
        .find(|&i| audio[i - 4..=i + 4].iter().all(|a| a.kind == Kind::Speech))
        .expect("a long phrase")
}

#[test]
fn a_drop_mid_turn_sends_only_the_open_turn_again() {
    let audio = natural(6, 4);
    let i = mid_phrase(&audio, 1_500);
    let drop_at = ms(100 * (i as u64 + 1) + 10);
    let srv = Server { drops: vec![drop_at], ..Default::default() };
    let mut sim = Sim::mic(audio, &[], srv);
    let out = sim.run(1, 2.0);
    sim.assert_text(&out);
    assert!(out.failure.is_none());
    assert!(sim.logs[0].dropped);
    assert!(sim.states("retrying") >= 1);
    // Only the turn that was open is sent again: speech back to the last pause long enough for
    // the server to end a turn on (shorter pauses are inside the turn).
    let resent = sim.resent();
    assert!(resent.contains(&(i as u32)));
    let vad = Server::default().vad_quiet;
    let start = (vad..i).rev().find(|&k| sim.audio[k + 1 - vad..=k].iter().all(|a| a.kind == Kind::Quiet)).unwrap() as u32;
    assert!(resent.iter().all(|&id| id > start && id as usize <= i + 2), "{resent:?} (turn from {start}, drop at {i})");
}

/// Phrases with short pauses that the server joins into one turn and our own guess does not.
fn joined_phrases(minutes: u64) -> Vec<A> {
    let mut v = Vec::new();
    add(&mut v, Kind::Quiet, 10, 0.002);
    while v.len() < (minutes * 600) as usize {
        add(&mut v, Kind::Speech, 20, 0.2);
        add(&mut v, Kind::Quiet, 4, 0.002);
        add(&mut v, Kind::Speech, 20, 0.2);
        add(&mut v, Kind::Quiet, 8, 0.002);
    }
    v
}

#[test]
fn a_drop_without_offsets_removes_the_repeated_words() {
    let audio = joined_phrases(4);
    // During the first phrase of a turn, after the turn before it was written.
    let i = (1_200..audio.len())
        .find(|&k| audio[k - 1].kind == Kind::Quiet && audio[k - 8].kind == Kind::Quiet && audio[k].kind == Kind::Speech)
        .unwrap()
        + 10;
    let drop_at = ms(100 * (i as u64 + 1) + 10);
    let srv = Server { offsets: false, drops: vec![drop_at], ..Default::default() };
    let mut sim = Sim::mic(audio, &[], srv);
    let out = sim.run(1, 2.0);
    sim.assert_text(&out);
    assert!(out.failure.is_none());
    // Words written before the drop were sent again (the guessed cover was short) and their
    // repeat was removed.
    let written_before: Vec<String> = sim
        .events
        .iter()
        .filter(|(t, _)| *t <= drop_at)
        .filter_map(|(_, e)| match e {
            Event::Final { text, .. } => Some(text.clone()),
            _ => None,
        })
        .flat_map(|t| t.split_whitespace().map(String::from).collect::<Vec<_>>())
        .collect();
    let resent = sim.resent();
    assert!(resent.iter().any(|&id| written_before.contains(&token(id))), "the seam was not exercised");
}

#[test]
fn go_away_brings_the_rotation_forward() {
    let srv = Server { go_away: Some((secs(100), secs(15))), ..Default::default() };
    let mut sim = Sim::mic(natural(5, 5), &[], srv);
    let out = sim.run(1, 2.0);
    sim.assert_text(&out);
    sim.assert_sent_once();
    let first = &sim.logs[0];
    assert!(!first.dropped, "the session was cut off");
    assert!(first.ended.unwrap() <= secs(113), "{:?}", first.ended);
    assert!(first.closed.unwrap() < secs(115));
    assert!(sim.logs.len() >= 2);
}

#[test]
fn late_finals_are_waited_for() {
    let srv = Server { latency: secs(3), ..Default::default() };
    let mut sim = Sim::mic(natural(20, 6), &[], srv);
    let out = sim.run(1, 2.0);
    sim.assert_text(&out);
    sim.assert_sent_once();
    sim.assert_within_limits();
    assert!(sim.logs.iter().all(|l| !l.dropped));
}

#[test]
fn a_last_turn_the_server_leaves_open_keeps_its_live_words() {
    let srv = Server { slow_end: Some((0, secs(15))), ..Default::default() };
    // Rotation lands in speech often enough that a turn is open at the cut.
    let mut audio = joined_phrases(11);
    audio.truncate(6_000);
    let mut sim = Sim::mic(audio, &[], srv);
    let out = sim.run(1, 2.0);
    sim.assert_text(&out);
    assert!(out.failure.is_none());
    assert!(!sim.logs[0].dropped);
    // The turn never got its finished text: its live words were taken, nothing was sent again.
    sim.assert_sent_once();
    assert!(sim.resent().is_empty());
    let l = &sim.logs[0];
    let waited = l.closed.unwrap() - l.ended.unwrap();
    assert!(waited <= OPEN_TURN_WAIT + secs(1), "waited {waited:?} for the open turn");
}

// ---- live text that moves on ----------------------------------------------------------------------

#[test]
fn a_sliding_live_text_keeps_the_words_it_drops() {
    // Long nonstop turns whose live text shows only the last 12 words.
    let srv = Server { interim_window: Some(12), max_turn: 400, vad_quiet: 30, ..Default::default() };
    let mut sim = Sim::mic(joined_phrases(4), &[], srv);
    let out = sim.run(1, 2.0);
    sim.assert_text(&out);
    sim.assert_sent_once();
    sim.assert_live_text_never_drops_words();
}

#[test]
fn a_live_text_that_starts_over_keeps_what_it_showed() {
    // The live text starts over every 25 words, and its finished turn holds the whole turn.
    let srv = Server { interim_reset: Some(25), max_turn: 400, vad_quiet: 30, ..Default::default() };
    let mut sim = Sim::mic(joined_phrases(4), &[], srv);
    let out = sim.run(1, 2.0);
    sim.assert_text(&out);
    sim.assert_live_text_never_drops_words();
}

#[test]
fn live_words_the_server_never_finishes_are_written() {
    // The live text starts over every 25 words, and the finished turn holds only the last part:
    // the earlier parts were shown live and nowhere else.
    let srv = Server { interim_reset: Some(25), final_last_part: true, max_turn: 400, vad_quiet: 30, ..Default::default() };
    let mut sim = Sim::mic(joined_phrases(4), &[], srv);
    let out = sim.run(1, 2.0);
    sim.assert_text(&out);
    sim.assert_live_text_never_drops_words();
}

#[test]
fn stopping_mid_turn_is_prompt() {
    // Stopped in the middle of a long turn whose finished text never comes.
    let srv = Server { slow_end: Some((0, secs(120))), interim_reset: Some(25), final_last_part: true, ..Default::default() };
    let mut audio = Vec::new();
    add(&mut audio, Kind::Quiet, 10, 0.002);
    add(&mut audio, Kind::Speech, 120, 0.2);
    let mut sim = Sim::mic(audio, &[], srv);
    let end_at = sim.end_at;
    let out = sim.run(1, 2.0);
    sim.assert_text(&out);
    assert!(out.failure.is_none(), "{:?}", out.failure);
    assert_eq!(sim.logs.len(), 1, "the audio was sent again");
    assert!(sim.now <= end_at + OPEN_TURN_WAIT + secs(1), "stopping took {:?}", sim.now - end_at);
}

#[test]
fn live_text_shifts_are_told_apart() {
    use Shift::*;
    let s = |old: &str, new: &str| interim_shift(old, new);
    // Grown, revised at the end, revised at the start.
    assert_eq!(s("a b c", "a b c d"), Same);
    assert_eq!(s("a b c d", "a b x d e"), Same);
    assert_eq!(s("a b c d e f", "z b c d e f g"), Same);
    // The first words dropped (a window).
    assert_eq!(s("a b c d e f g h", "d e f g h i"), Slide("a b c".len()));
    assert_eq!(s("a b c d e f g h", "f g h i j"), Slide("a b c d e".len()));
    // Started over.
    assert_eq!(s("a b c d e f g h", "i j"), Reset);
    assert_eq!(s("a b c d e f g h", "i"), Reset);
    // Too short to tell: kept as a revision.
    assert_eq!(s("a b c", "x"), Same);
    assert_eq!(s("", "a"), Same);
}

#[test]
fn a_session_that_stops_answering_is_replaced() {
    let srv = Server { stall: Some((0, secs(60))), ..Default::default() };
    let mut sim = Sim::mic(natural(4, 7), &[], srv);
    let out = sim.run(1, 2.0);
    sim.assert_text(&out);
    assert!(out.failure.is_none());
    assert!(sim.logs.len() >= 2);
    let replaced = sim.logs[1].opened;
    assert!(replaced > secs(80) && replaced < secs(110), "replaced at {replaced:?}");
}

#[test]
fn failures_back_off_and_move_to_the_next_key() {
    let busy = || Err(Failure::Retry("1011 overloaded".into()));
    let srv = Server { connects: VecDeque::from([busy(), busy(), busy(), busy()]), ..Default::default() };
    let mut sim = Sim::mic(natural(2, 8), &[], srv);
    let out = sim.run(2, 2.0);
    sim.assert_text(&out);
    let keys: Vec<usize> = sim.connect_log.iter().map(|c| c.1).collect();
    assert_eq!(&keys[..5], &[0, 0, 0, 0, 1]);
    let gaps: Vec<u64> = sim.connect_log.windows(2).take(3).map(|w| (w[1].0 - w[0].0).as_millis() as u64).collect();
    // 1, 2 and 4 seconds between tries (each try takes 300 ms to fail).
    for (gap, want) in gaps.iter().zip([1_000u64, 2_000, 4_000]) {
        assert!(*gap >= want && *gap <= want + 400, "{gaps:?}");
    }
    assert_eq!(sim.logs[0].key, 1);
}

#[test]
fn a_key_over_quota_rests_while_the_next_one_works() {
    let srv = Server {
        connects: VecDeque::from([Err(Failure::Key { kind: "quota", detail: "RESOURCE_EXHAUSTED".into() })]),
        drops: vec![secs(40)],
        ..Default::default()
    };
    let mut sim = Sim::mic(natural(2, 9), &[], srv);
    let out = sim.run(2, 2.0);
    sim.assert_text(&out);
    assert!(out.failure.is_none());
    let keys: Vec<usize> = sim.connect_log.iter().map(|c| c.1).collect();
    // Key 2 at once, and still key 2 after the drop (key 1 is resting).
    assert_eq!(keys, [0, 1, 1]);
    assert!(sim.connect_log[1].0 - sim.connect_log[0].0 < ms(400));
    assert!(sim.events.iter().any(|(_, e)| matches!(e, Event::KeyProblem { key: 0, kind: "quota", .. })));
}

#[test]
fn refused_keys_stop_the_run_but_not_the_microphone() {
    let bad = || Err(Failure::Key { kind: "invalid", detail: "API key not valid".into() });
    let srv = Server { connects: VecDeque::from([bad(), bad()]), ..Default::default() };
    let mut sim = Sim::mic(natural(1, 10), &[], srv);
    let out = sim.run(2, 2.0);
    assert!(out.failure.as_deref().is_some_and(|f| f.starts_with("invalid")));
    assert!(out.text.is_empty());
    // The whole input was taken in.
    assert!(sim.ended);
    assert_eq!(sim.states("failed"), 1);
}

// ---- pauses, noise, paragraphs -------------------------------------------------------------------

#[test]
fn a_pause_of_the_microphone_ends_the_session_there() {
    let mut audio = Vec::new();
    add(&mut audio, Kind::Quiet, 10, 0.002);
    add(&mut audio, Kind::Speech, 40, 0.2);
    add(&mut audio, Kind::Speech, 40, 0.2);
    add(&mut audio, Kind::Quiet, 10, 0.002);
    // Paused in the middle of speech for 30 s.
    let mut sim = Sim::mic(audio, &[(50, secs(30))], Server::default());
    let out = sim.run(1, 2.0);
    sim.assert_text(&out);
    sim.assert_sent_once();
    assert_eq!(sim.logs.len(), 2);
    assert!(sim.logs[0].ended.unwrap() <= ms(5_000 + 300), "{:?}", sim.logs[0].ended);
    assert_eq!(*sim.logs[0].received.last().unwrap(), 49);
    assert_eq!(sim.logs[1].received[0], 50);
}

#[test]
fn noise_at_the_end_is_not_sent_again() {
    let mut audio = Vec::new();
    add(&mut audio, Kind::Quiet, 10, 0.002);
    add(&mut audio, Kind::Speech, 30, 0.2);
    add(&mut audio, Kind::Quiet, 10, 0.002);
    add(&mut audio, Kind::Noise, 3, 0.1);
    add(&mut audio, Kind::Quiet, 2, 0.002);
    let mut sim = Sim::mic(audio, &[], Server::default());
    let out = sim.run(1, 2.0);
    sim.assert_text(&out);
    sim.assert_sent_once();
    assert_eq!(sim.logs.len(), 1);
    assert!(out.failure.is_none(), "{:?}", out.failure);
}

#[test]
fn stopping_during_noise_ends_promptly_without_a_warning() {
    // The recording is stopped while the microphone hears 1.4 s of breath or room noise.
    let mut audio = Vec::new();
    add(&mut audio, Kind::Quiet, 10, 0.002);
    add(&mut audio, Kind::Speech, 30, 0.2);
    add(&mut audio, Kind::Quiet, 3, 0.002);
    add(&mut audio, Kind::Noise, 14, 0.1);
    let mut sim = Sim::mic(audio, &[], Server::default());
    let end_at = sim.end_at;
    let out = sim.run(1, 2.0);
    sim.assert_text(&out);
    assert!(out.failure.is_none(), "{:?}", out.failure);
    assert_eq!(sim.logs.len(), 1, "the noise was sent to another session");
    assert!(sim.now <= end_at + secs(4), "stopping took {:?}", sim.now - end_at);
}

#[test]
fn an_open_turn_at_the_end_keeps_its_words() {
    // The last turn never gets its finished text: what was seen live is kept.
    let srv = Server { slow_end: Some((0, secs(60))), ..Default::default() };
    let mut audio = Vec::new();
    add(&mut audio, Kind::Quiet, 10, 0.002);
    add(&mut audio, Kind::Speech, 30, 0.2);
    let mut sim = Sim::mic(audio, &[], srv);
    let end_at = sim.end_at;
    let out = sim.run(1, 2.0);
    sim.assert_text(&out);
    assert_eq!(sim.logs.len(), 1, "the audio was sent again");
    assert!(sim.now <= end_at + OPEN_TURN_WAIT + secs(1), "stopping took {:?}", sim.now - end_at);
}

#[test]
fn a_long_pause_starts_a_paragraph() {
    let mut audio = Vec::new();
    add(&mut audio, Kind::Quiet, 10, 0.002);
    add(&mut audio, Kind::Speech, 20, 0.2);
    // A 2 s pause between phrases stays in the same paragraph.
    add(&mut audio, Kind::Quiet, 20, 0.002);
    add(&mut audio, Kind::Speech, 20, 0.2);
    add(&mut audio, Kind::Quiet, 50, 0.002);
    add(&mut audio, Kind::Speech, 20, 0.2);
    add(&mut audio, Kind::Quiet, 10, 0.002);
    let mut sim = Sim::mic(audio, &[], Server::default());
    let out = sim.run(1, 2.0);
    sim.assert_text(&out);
    let paras: Vec<bool> = sim
        .events
        .iter()
        .filter_map(|(_, e)| match e {
            Event::Final { paragraph, .. } => Some(*paragraph),
            _ => None,
        })
        .collect();
    assert_eq!(paras, [false, false, true]);
    assert_eq!(out.text.matches("\n\n").count(), 1);
}

// ---- helpers -------------------------------------------------------------------------------------

#[test]
fn repeats_are_stripped_from_the_seam() {
    assert_eq!(strip_repeat("one two three four", "three four five six"), "five six");
    assert_eq!(strip_repeat("one two three four", "Three, four! five"), "five");
    assert_eq!(strip_repeat("one two three", "four five"), "four five");
    // A single word is not taken for a repeat.
    assert_eq!(strip_repeat("one two three", "three four"), "three four");
    assert_eq!(strip_repeat("a b c", "b c"), "");
    assert_eq!(strip_repeat("", "a b"), "a b");
    // Line breaks in what is kept stay.
    assert_eq!(strip_repeat("x y", "x y\n\nz"), "z");
    assert_eq!(strip_repeat("سلام علیکم", "سلام علیکم و رحمة الله"), "و رحمة الله");
    // A repeat that starts before the words compared, or with a word heard differently: cut
    // after the last words of the transcript.
    assert_eq!(strip_repeat("one two three four", "zero one two three four five"), "five");
    assert_eq!(strip_repeat("a b c d e f", "a X c d e f g h"), "g h");
    // Punctuation after the repeat stays.
    assert_eq!(strip_repeat("c d", "c d ، e"), "، e");
    assert_eq!(align("a b", "c d"), Seen::New(0));
    // Words found whole inside the transcript are a repeat when there are enough of them.
    assert_eq!(align("a b c d e f g", "b c d e"), Seen::Repeat);
    assert_eq!(align("a b c d e f g", "b c"), Seen::Undecided);
    assert_eq!(align("a b c d e f g", "b c x y"), Seen::Undecided);
    assert_eq!(align("a b c d e f g", "x b c"), Seen::New(0));
}

#[test]
fn durations_are_read() {
    assert_eq!(duration_secs("12.300s"), Some(12.3));
    assert_eq!(duration_secs("5s"), Some(5.0));
    assert_eq!(duration_secs("5"), None);
    assert_eq!(duration_secs("-1s"), None);
}

#[test]
fn tail_keeps_the_last_words() {
    assert_eq!(tail_words("a b c d", 2), "c d");
    assert_eq!(tail_words("a", 5), "a");
}

// ---- random runs ---------------------------------------------------------------------------------

/// A random run: speech, server delays, drops, GoAways and pauses of the microphone.
fn random_case(seed: u64) -> (Sim, usize, String, bool) {
    let mut r = Lcg(seed * 7 + 3);
    let minutes = r.range(2, 24);
    let audio = if r.range(0, 3) == 0 { joined_phrases(minutes) } else { natural(minutes, seed) };
    let len = audio.len() as u64;
    let offsets = r.range(0, 2) > 0;
    let mut drops: Vec<Duration> = (0..r.range(0, 3)).map(|_| ms(r.range(1_000, len * 100))).collect();
    drops.sort();
    let go_away = (r.range(0, 3) == 0).then(|| (ms(r.range(1_000, len * 100)), secs(r.range(3, 30))));
    let pauses: Vec<(usize, Duration)> = if r.range(0, 3) == 0 {
        let mut p: Vec<(usize, Duration)> =
            (0..r.range(1, 3)).map(|_| (r.range(20, len - 1) as usize, secs(r.range(1, 40)))).collect();
        p.sort_by_key(|x| x.0);
        p.dedup_by_key(|x| x.0);
        p
    } else {
        Vec::new()
    };
    let latency = ms(r.range(100, 3_500));
    let srv = Server { offsets, latency, drops: drops.clone(), go_away, ..Default::default() };
    let keys = 1 + r.range(0, 1) as usize;
    let what = format!(
        "seed {seed}: {minutes} min, offsets {offsets}, latency {latency:?}, drops {drops:?}, go_away {go_away:?}, pauses {pauses:?}"
    );
    (Sim::mic(audio, &pauses, srv), keys, what, offsets)
}

/// Many runs with random speech, delays, drops, GoAways and pauses of the microphone: every word
/// is written once, and with offsets and no drop every block is sent once.
#[test]
fn random_runs_keep_every_word() {
    let n = std::env::var("RANDOM_SEEDS").ok().and_then(|v| v.parse().ok()).unwrap_or(60u64);
    for seed in 0..n {
        let (mut sim, keys, what, offsets) = random_case(seed);
        let out = sim.run(keys, 2.0);
        assert!(out.failure.is_none(), "{what}: {:?}", out.failure);
        let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            if offsets {
                sim.assert_text(&out);
            } else {
                let repeats = sim.assert_text_but_single_repeats(&out);
                assert!(repeats <= sim.logs.len(), "{repeats} repeated words");
            }
            sim.assert_within_limits();
            if offsets && sim.logs.iter().all(|l| !l.dropped) {
                sim.assert_sent_once();
            }
        }));
        if let Err(e) = result {
            panic!("{what}: {}", e.downcast_ref::<String>().cloned().unwrap_or_default());
        }
    }
}

/// A harsher random run: many drops, slow answers, refused connections, a session that stops
/// answering, a server that ends turns on longer pauses, and files sent fast.
fn hard_case(seed: u64) -> (Sim, usize, String, bool) {
    let mut r = Lcg(seed * 13 + 5);
    let minutes = r.range(2, 22);
    let audio = if r.range(0, 2) == 0 { joined_phrases(minutes) } else { natural(minutes, seed + 1_000) };
    let len = audio.len() as u64;
    let file = r.range(0, 3) == 0;
    let span = if file { len * 25 } else { len * 100 };
    let offsets = r.range(0, 2) > 0;
    let mut drops: Vec<Duration> = (0..r.range(0, 6)).map(|_| ms(r.range(500, span))).collect();
    drops.sort();
    let connects: VecDeque<Result<(), Failure>> =
        (0..r.range(0, 4)).map(|_| Err(Failure::Retry("1011 overloaded".into()))).collect();
    let stall = (r.range(0, 4) == 0).then(|| (r.range(0, 2) as usize, ms(r.range(1_000, span))));
    let go_away = (r.range(0, 3) == 0).then(|| (ms(r.range(1_000, span)), secs(r.range(3, 30))));
    let srv = Server {
        offsets,
        latency: ms(r.range(100, 6_000)),
        vad_quiet: r.range(3, 12) as usize,
        max_turn: r.range(40, 300) as usize,
        drops: drops.clone(),
        connects,
        stall,
        go_away,
        ..Default::default()
    };
    let keys = 1 + r.range(0, 2) as usize;
    let what = format!(
        "hard seed {seed}: {minutes} min, file {file}, offsets {offsets}, latency {:?}, vad {}, max_turn {}, drops {drops:?}, stall {stall:?}, go_away {go_away:?}",
        srv.latency, srv.vad_quiet, srv.max_turn
    );
    let sim = if file { Sim::file(audio, ms(25), srv) } else { Sim::mic(audio, &[], srv) };
    (sim, keys, what, offsets)
}

#[test]
fn hard_random_runs_keep_every_word() {
    let n = std::env::var("HARD_SEEDS").ok().and_then(|v| v.parse().ok()).unwrap_or(40u64);
    for seed in 0..n {
        let (mut sim, keys, what, _) = hard_case(seed);
        let speed = if what.contains("file true") { 6.0 } else { 2.0 };
        let out = sim.run(keys, speed);
        assert!(out.failure.is_none(), "{what}: {:?}", out.failure);
        let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            if what.contains("offsets true") {
                sim.assert_text(&out);
            } else {
                let repeats = sim.assert_text_but_single_repeats(&out);
                assert!(repeats <= sim.logs.len(), "{repeats} repeated words");
            }
            sim.assert_within_limits();
        }));
        if let Err(e) = result {
            panic!("{what}: {}", e.downcast_ref::<String>().cloned().unwrap_or_default());
        }
    }
}

/// Prints one random run, for looking into a failure: `SEED=<n> [HARD=1] cargo test trace_case
/// -- --nocapture`. Does nothing without `SEED`.
#[test]
fn trace_case() {
    let Ok(seed) = std::env::var("SEED") else { return };
    let seed: u64 = seed.parse().unwrap();
    let (mut sim, keys, what, _) = if std::env::var("HARD").is_ok() { hard_case(seed) } else { random_case(seed) };
    let speed = if what.contains("file true") { 6.0 } else { 2.0 };
    let out = sim.run(keys, speed);
    println!("{what}");
    for (i, l) in sim.logs.iter().enumerate() {
        println!(
            "session {i}: opened {:?} ended {:?} closed {:?} dropped {} blocks {:?}..{:?}",
            l.opened,
            l.ended,
            l.closed,
            l.dropped,
            l.received.first(),
            l.received.last()
        );
    }
    for (t, e) in &sim.events {
        match e {
            Event::Interim(_) => {}
            Event::Final { text, .. } => {
                let w: Vec<&str> = text.split_whitespace().collect();
                println!("{t:?} final {}..{} ({})", w[0], w[w.len() - 1], w.len());
            }
            e => println!("{t:?} {e:?}"),
        }
    }
    let _ = out;
}
