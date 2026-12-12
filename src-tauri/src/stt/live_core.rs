//! The bookkeeping of a Gemini Transcribe Live run, kept apart from the network so it can be
//! tested: which audio goes to which session, where a session is cut, what is sent again after a
//! failure and which words are kept. `live.rs` drives it over a real WebSocket (fed by the
//! microphone or by a file); the tests in `live_core/tests.rs` drive it with a simulated server
//! and clock.
//!
//! # What the API gives (ai.google.dev, checked 2026-12)
//!
//! * A transcription session streams for at most 10 minutes. `goAway.timeLeft` announces an
//!   earlier end. `realtimeInput.audioStreamEnd` makes the server finish the open turn at once;
//!   the connection stays usable afterwards.
//! * `serverContent.interimInputTranscription` is the turn being spoken; `inputTranscription` is
//!   a finished turn, with optional `startOffset`/`endOffset` "relative to the start of the
//!   audio". `voiceActivity` (`type` ACTIVITY_START/ACTIVITY_END, `audioOffset`) is listed in the
//!   reference too. None of these is promised, so every use below has a safe fallback.
//!
//! # How audio moves
//!
//! Audio arrives as numbered blocks of about 100 ms. Every block stays in `pending` until a
//! finished turn is known to cover it (or its session ended with all its words in); only then is
//! it dropped. One session is open at a time and gets blocks strictly in order, each block once.
//!
//! * **Rotation.** A session is replaced before the 10-minute limit. From 9:00 of session age (the
//!   larger of its wall-clock time and the audio sent, so a file sent faster than real time
//!   rotates early enough) it waits for a pause: 500 ms of quiet at first, then 300 ms, then
//!   200 ms as the hard point (9:35) nears. In the last five seconds it stops sending, holds up to
//!   1.5 s of new audio and cuts after the first quiet block in it, else after its quietest
//!   block, so even nonstop speech is cut between words where it can be. A GoAway brings the hard
//!   point forward to its `timeLeft` less two seconds. The cut is the last audio the old session
//!   gets: it is sent `audioStreamEnd`, its last words are awaited, and only then is it closed.
//!   The next session starts with the first block after the cut, so nothing is sent twice and
//!   nothing is skipped. Audio heard meanwhile waits in `pending` and goes to the new session,
//!   faster than real time until it has caught up.
//! * **A forced cut has no overlap.** Sending the last second to both sessions would make two
//!   transcripts of it, and words split differently cannot be matched safely, so a duplicate or a
//!   deleted word would be likely. A cut at the quietest 100 ms after 35 s without any pause
//!   splits a word only in nonstop noise.
//! * **Closing.** After `audioStreamEnd` the session is closed once its words are in: with no
//!   turn open and its audio covered, after one quiet second. Speech-like audio that got no
//!   words is taken for noise after 2.5 s without words, when the server gave words after it
//!   went out, or when it is under a second and the server is answering at all. Otherwise the
//!   session is closed after 10 s and that audio goes to the next session. The hard point (9:35)
//!   plus this wait stays under 10 minutes. Only interim and finished words count as answers;
//!   a GoAway or any other message says nothing about the audio.
//! * **What a finished turn covers.** Its `endOffset` when given (or the last ACTIVITY_END
//!   offset), counted from the session's first block and checked to be plausible. Without one,
//!   a guess that covers less rather than more: the smaller of "one block per word from the
//!   turn's first speech" (nobody says ten words a second) and "the first pause after its first
//!   speech" (the server ends turns at pauses, unless it cuts a long one in mid-speech). Covering
//!   too little only means more audio is sent again after a failure; covering too much would
//!   lose it. A guess lags behind the truth, so it is set right whenever no turn is open and the
//!   server has said nothing for 2.5 s after giving words for everything sent.
//! * **Failures.** A drop, a refusal or a session that gives no words for 20 s while speech is
//!   sent ends the session; the blocks not covered stay in `pending` and go to the next session.
//!   Waits are 1, 2, 4, 8 and 15 s; after four failures in a row the next key takes over. A
//!   refused key is dropped; a key over its quota rests for a minute while the others work. The
//!   model is never changed.
//! * **No words twice.** `written_to` bounds the audio the written words came from. A session
//!   sent audio before it (only possible after a guessed cover) keeps its finished turns back
//!   and lines them up with the end of the transcript ([`align`]): words that run up to the end
//!   of the transcript, or words that contain its last four words, are a repeat up to there; a
//!   run found whole inside the transcript is all repeat; words whose start is not in it are
//!   new. They are written as soon as it is clear where the new words start, or once the
//!   session has passed that audio. If the session ends first, they stay kept back and are lined
//!   up again together with the next session's words. A repeat of a single word is not removed,
//!   since it may really have been said twice. With exact covers nothing is repeated and nothing
//!   is removed.
//! * **Live text that moves on.** The server's interim text is not promised to grow until its
//!   turn is finished: on long nonstop speech it may drop its first words (a sliding window) or
//!   start over without a finished turn for what it showed. Either way those words are kept as
//!   live segments ([`interim_shift`]) and shown before the new interim, so nothing seen
//!   disappears. A finished turn that contains most of a segment's words replaces it; segments
//!   before such a turn, or before a turn that ends the open interim, that no turn covered are
//!   written ahead of it. When a session ends with a turn still open, its live words are written
//!   after [`OPEN_TURN_WAIT`] instead of sending that audio again, so stopping is prompt.
//! * **Silence and pauses.** With no session open, quiet before speech is kept only as a 3 s
//!   lead-in and a session opens only when speech waits. A pause of the microphone ends the open
//!   session there (`audioStreamEnd`), since without audio the server cannot see the turn end.

use std::collections::VecDeque;
use std::time::Duration;

/// Sample rate of the audio sent.
pub const RATE: u64 = 16_000;
/// One block: 100 ms.
pub const BLOCK: usize = 1_600;

/// From this session age a pause is awaited to start a new session.
pub const ROTATE_AFTER: Duration = Duration::from_secs(540);
/// The session is cut at this age whatever is being said (the limit is 10 minutes).
pub const HARD_AGE: Duration = Duration::from_secs(575);
/// In the last seconds before the hard point new audio is held back to pick the cut.
const FORCE_WINDOW: Duration = Duration::from_secs(5);
/// At most this many blocks (1.5 s) are held back to find a cut.
const HOLD_MAX: usize = 15;
/// GoAway's time left is shortened by this much.
const GOAWAY_MARGIN: Duration = Duration::from_secs(2);
/// When GoAway gives no time.
const GOAWAY_DEFAULT: Duration = Duration::from_secs(10);
/// Quiet blocks kept before speech when no session is open (3 s).
const LEAD_IN: usize = 30;
/// A pause this long (4 s) before speech starts a new paragraph. Shorter pauses
/// between phrases keep the text flowing in one paragraph.
const PARAGRAPH_BLOCKS: usize = 40;
/// Blocks kept while no session can take them (30 minutes); older ones are dropped.
const PENDING_MAX: usize = 18_000;
/// Quiet blocks that make a pause between phrases, for the guessed cover.
const PAUSE_BLOCKS: usize = 3;
/// After `audioStreamEnd`, with the audio covered: close after this long without messages.
const SETTLE: Duration = Duration::from_millis(1_000);
/// ... with speech-like audio that got no words but an answer since: close after this long.
const GRACE: Duration = Duration::from_millis(2_500);
/// ... and at the latest after this long.
const FLUSH_WAIT: Duration = Duration::from_secs(10);
/// Uncovered speech-like audio up to this long (1 s) that got no words is taken for noise.
const NOISE_BLOCKS: usize = 10;
/// At the end of the input, speech-like audio without words after the session's last words is
/// taken as noise when it is this short (3 s)…
const END_NOISE_BLOCKS: usize = 30;
/// …and the session gave words within this long before the end.
const END_ANSWERED: Duration = Duration::from_secs(5);
/// After `audioStreamEnd` with a turn still open: its live words are taken as final after this
/// long without new words (or at [`FLUSH_WAIT`]), so stopping never waits on a turn the server
/// does not finish, and nothing seen live is lost.
const OPEN_TURN_WAIT: Duration = Duration::from_millis(6_500);
/// Words that must line up to take a new interim for the old one moved on (a sliding window).
const SLIDE_MATCH: usize = 3;
/// An interim of at least this many words followed by one under half its length that does not
/// continue it: the server started its live text over without finishing the old one.
const RESET_MIN: usize = 6;
/// Share of a live segment's words found in a finished turn for the turn to cover it.
const COVERED: f64 = 0.5;
/// No message at all for this long while speech is sent: the session is stuck.
const STALL: Duration = Duration::from_secs(20);
/// ... and at least this much speech (5 s) went out unanswered.
const STALL_LOUD: usize = 50;
/// Waits between tries after a failure, in seconds.
const BACKOFF: [u64; 5] = [1, 2, 4, 8, 15];
/// Failures in a row on one key before the next key is tried.
const FAILS_PER_KEY: u32 = 4;
/// Failures in a row (with no words between) allowed after the input has ended.
const FINAL_TRIES: u32 = 5;
/// Sessions that may leave the same audio unanswered before it is given up.
const MAX_TRIES: u8 = 3;
/// A key over its quota is not used for this long.
const QUOTA_REST: Duration = Duration::from_secs(60);
/// Quota refusals in a row (with no words between) before the run stops.
const QUOTA_HITS_MAX: u32 = 6;
/// A session may take this much backlog at once, in seconds.
const SLACK_SECS: f64 = 3.0;
/// Words of the transcript compared with a resent session's words (more than a session holds).
const SEAM_WORDS: usize = 4_000;
/// The shortest repeat that is removed.
const SEAM_MIN: usize = 2;
/// Words that must match to take a resent session's words for a repeat without the end of the
/// transcript, or to find the transcript's end in them.
const ANCHOR: usize = 4;
/// The loop's wait when there is nothing to do.
pub const TICK: Duration = Duration::from_millis(20);

/// About 100 ms of 16 kHz mono audio and whether it sounds like speech.
#[derive(Debug, Clone, PartialEq)]
pub struct Block {
    pub pcm: Vec<i16>,
    pub quiet: bool,
    /// Loudness (RMS, 0..1), used to pick a cut in nonstop speech.
    pub level: f32,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Input {
    Block(Block),
    /// The microphone was paused: the open session ends after the audio so far.
    Pause,
    /// No more audio.
    End,
}

/// Why a connection ended or could not start.
#[derive(Debug, Clone, PartialEq)]
pub enum Failure {
    /// The key was refused (`invalid`) or is over its allowance (`quota`).
    Key { kind: &'static str, detail: String },
    /// The model or the request is not accepted: trying again will not help.
    Fatal(String),
    /// Busy, a network drop or a timeout: try again.
    Retry(String),
}

/// What the server said, reduced to what the run needs.
#[derive(Debug, Clone, PartialEq)]
pub enum ServerMsg {
    /// The turn being spoken (replaces the previous interim text).
    Interim(String),
    /// A finished turn and, when given, where it ends (seconds into the session's audio).
    Final { text: String, end: Option<f64> },
    /// `voiceActivity` ACTIVITY_END and its offset (seconds into the session's audio).
    ActivityEnd(Option<f64>),
    /// The connection will be closed after this long.
    GoAway(Option<Duration>),
    Other,
}

/// What the run reports, in order.
#[derive(Debug, Clone, PartialEq)]
pub enum Event {
    Interim(String),
    Final { text: String, paragraph: bool },
    /// `waiting` (for speech), `connecting`, `open`, `rotating`, `retrying`, `failed`, `idle`.
    State { state: &'static str, key: Option<usize>, attempt: Option<u32>, detail: Option<String> },
    KeyProblem { key: usize, kind: &'static str, detail: String },
}

/// The world the run acts on: a clock, the audio source, one connection and the listener.
pub trait Io {
    /// Time since the run started.
    fn now(&self) -> Duration;
    fn sleep(&mut self, d: Duration);
    fn cancelled(&self) -> bool;
    /// The next input; with `wait`, waits up to [`TICK`] for one.
    fn input(&mut self, wait: bool) -> Option<Input>;
    /// Opens a session with key number `key` and waits until its setup is accepted.
    fn connect(&mut self, key: usize) -> Result<(), Failure>;
    fn send_audio(&mut self, pcm: &[i16]) -> Result<(), Failure>;
    fn send_end(&mut self) -> Result<(), Failure>;
    /// The next message, waiting up to [`TICK`]; `None` when nothing came.
    fn read(&mut self) -> Result<Option<ServerMsg>, Failure>;
    fn close(&mut self);
    fn emit(&mut self, ev: Event);
    /// How many blocks wait unsent, for a file feeder that should not run ahead.
    fn backlog(&mut self, _unsent: usize) {}
}

pub struct Options {
    /// Number of keys, tried in order.
    pub keys: usize,
    /// Fastest the audio may go out, in multiples of real time (catching up after a reconnect).
    pub max_speed: f64,
    /// The input is the microphone: when the run fails for good it keeps taking the input until
    /// it ends, so the recording is never held up.
    pub live_input: bool,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct Outcome {
    pub text: String,
    /// Set when the run ended before every word was written.
    pub failure: Option<String>,
    pub cancelled: bool,
    /// Seconds of audio taken in.
    pub audio_secs: f64,
}

struct Held {
    pcm: Vec<i16>,
    quiet: bool,
    level: f32,
    /// First sample, counted from the start of the run.
    pos: u64,
    /// Sessions that were sent this block and gave no answer.
    tries: u8,
    /// The first speech after a long pause.
    para: bool,
}

#[derive(Debug, Clone, Copy, PartialEq)]
enum EndKind {
    Rotate,
    Pause,
    Finish,
}

#[derive(Debug, Clone, Copy)]
struct Ending {
    at: Duration,
    /// Blocks before this one belong to the ending session.
    upto: u64,
}

/// Finished turns of a session that was sent audio whose words may already be written, kept
/// until the session has passed that audio.
struct Seam {
    tail: String,
    upto: u64,
    held: Vec<(String, bool)>,
}

impl Seam {
    fn joined(&self) -> String {
        let mut joined = String::new();
        for (i, (t, p)) in self.held.iter().enumerate() {
            if i > 0 {
                joined.push_str(if *p { "\n\n" } else { " " });
            }
            joined.push_str(t);
        }
        joined
    }
}

struct Sess {
    opened: Duration,
    /// Sample position of the session's first block (its audio offset 0).
    first_pos: u64,
    /// Next block to send.
    next: u64,
    sent_samples: u64,
    /// Quiet blocks at the end of what was sent.
    quiet_run: usize,
    /// When words (interim or finished) last came; other messages say nothing about the audio.
    last_words: Duration,
    /// Words came after the last speech block went out.
    answered: bool,
    /// The session has given words at all.
    heard_words: bool,
    /// When the first speech block went out with no words since, and how many since.
    unanswered: Option<Duration>,
    unanswered_loud: usize,
    interim: String,
    /// Live words the server moved past without finishing them yet, oldest first.
    carried: Vec<String>,
    /// The last change to the live text was a slide (its dropped words joined `carried`'s last).
    slid: bool,
    activity_end: Option<f64>,
    go_away_by: Option<Duration>,
    /// First block held back while the cut is picked.
    hold_from: Option<u64>,
    ending: Option<Ending>,
    seam: Option<Seam>,
}

impl Sess {
    /// The live text as shown: the segments moved past, then the current interim.
    fn shown(&self) -> String {
        let mut out = self.carried.join(" ");
        if !self.interim.is_empty() {
            if !out.is_empty() {
                out.push(' ');
            }
            out.push_str(&self.interim);
        }
        out
    }

    /// A turn is being spoken that has no finished text yet.
    fn open_turn(&self) -> bool {
        !self.interim.is_empty() || !self.carried.is_empty()
    }

    /// Takes in a new interim text, keeping the words the old one had that the new one drops.
    fn take_interim(&mut self, t: String) {
        match interim_shift(&self.interim, &t) {
            Shift::Same => {}
            Shift::Slide(at) => {
                let piece = self.interim[..at].trim().to_string();
                self.carry_live(piece, self.slid);
                self.slid = true;
            }
            Shift::Reset => {
                let old = std::mem::take(&mut self.interim);
                self.carry_live(old, self.slid);
                self.slid = false;
            }
        }
        self.interim = t;
    }

    fn carry_live(&mut self, piece: String, join: bool) {
        if piece.is_empty() {
            return;
        }
        match self.carried.last_mut() {
            Some(last) if join => {
                last.push(' ');
                last.push_str(&piece);
            }
            _ => self.carried.push(piece),
        }
    }

    fn age(&self, now: Duration) -> Duration {
        now.saturating_sub(self.opened).max(Duration::from_secs_f64(self.sent_samples as f64 / RATE as f64))
    }

    /// Time left before the session must be cut.
    fn left(&self, now: Duration) -> Duration {
        let by_age = HARD_AGE.saturating_sub(self.age(now));
        match self.go_away_by {
            Some(by) => by_age.min(by.saturating_sub(now)),
            None => by_age,
        }
    }

    fn searching(&self, now: Duration) -> bool {
        self.age(now) >= ROTATE_AFTER || self.go_away_by.is_some()
    }

    fn send(&mut self, io: &mut impl Io, b: &Held, now: Duration) -> Result<(), Failure> {
        io.send_audio(&b.pcm)?;
        self.next += 1;
        self.sent_samples += b.pcm.len() as u64;
        if b.quiet {
            self.quiet_run += 1;
        } else {
            self.quiet_run = 0;
            self.answered = false;
            self.unanswered.get_or_insert(now);
            self.unanswered_loud += 1;
        }
        Ok(())
    }
}

/// Quiet blocks needed for a cut with `left` time left; `None` in the last seconds (held cut).
fn quiet_needed(left: Duration) -> Option<usize> {
    if left > Duration::from_secs(20) {
        Some(5)
    } else if left > Duration::from_secs(10) {
        Some(3)
    } else if left > FORCE_WINDOW {
        Some(2)
    } else {
        None
    }
}

pub struct Core {
    opt: Options,
    pending: VecDeque<Held>,
    /// Number of `pending[0]`.
    base: u64,
    next_pos: u64,
    /// Speech blocks in `pending`.
    loud: usize,
    input_done: bool,
    /// Pauses of the microphone: a session that reaches one ends there.
    marks: VecDeque<u64>,
    sess: Option<Sess>,
    /// Blocks before this one were sent to some session.
    heard_to: u64,
    /// Quiet blocks in a row at the end of the input, for paragraphs.
    quiet_in: usize,
    /// A long pause came before the next words to be written.
    para: bool,
    /// Words written so far come from audio before this block at most. When it is past `base`,
    /// audio still pending may already have its words written (a guessed cover lags), so a
    /// session sent it again keeps its words back to remove the repeat.
    written_to: u64,
    /// Kept-back turns of a session that ended before it passed its resent audio; the next
    /// session keeps them back too.
    carry: Vec<(String, bool)>,
    key: usize,
    dead: Vec<bool>,
    /// A key over its quota is not used before this time.
    rest: Vec<Duration>,
    fails: u32,
    attempts: u32,
    quota_hits: u32,
    next_try: Duration,
    retrying: bool,
    final_tries: u32,
    last_error: Option<String>,
    text: String,
    failure: Option<String>,
    stopped: bool,
    /// Speech blocks given up on (unanswered three times) or dropped for memory.
    lost_blocks: u64,
}

impl Core {
    pub fn new(opt: Options) -> Self {
        let keys = opt.keys.max(1);
        Self {
            opt,
            pending: VecDeque::new(),
            base: 0,
            next_pos: 0,
            loud: 0,
            input_done: false,
            marks: VecDeque::new(),
            sess: None,
            heard_to: 0,
            quiet_in: 0,
            para: false,
            written_to: 0,
            carry: Vec::new(),
            key: 0,
            dead: vec![false; keys],
            rest: vec![Duration::ZERO; keys],
            fails: 0,
            attempts: 0,
            quota_hits: 0,
            next_try: Duration::ZERO,
            retrying: false,
            final_tries: FINAL_TRIES,
            last_error: None,
            text: String::new(),
            failure: None,
            stopped: false,
            lost_blocks: 0,
        }
    }

    /// Runs until the input has ended and its words are written, the run failed for good or it
    /// was cancelled.
    pub fn run(&mut self, io: &mut impl Io) -> Outcome {
        self.state(io, "waiting", None, None);
        loop {
            if io.cancelled() {
                if let Some(mut s) = self.sess.take() {
                    io.close();
                    self.end_seam(io, s.seam.take());
                }
                self.flush_carry(io);
                return self.outcome(true);
            }
            let idle = self.sess.is_none();
            self.take_input(io, idle);
            if self.stopped {
                if let Some(mut s) = self.sess.take() {
                    io.close();
                    self.end_seam(io, s.seam.take());
                }
                self.flush_carry(io);
                if !self.opt.live_input || self.input_done {
                    break;
                }
                // The microphone keeps going; what it sends is let go.
                while self.pop_front().is_some() {}
                self.marks.clear();
                continue;
            }
            if self.sess.is_some() {
                match self.step(io) {
                    Ok(None) => {}
                    Ok(Some(answered)) => {
                        io.close();
                        self.after_close(io, answered);
                    }
                    Err(f) => {
                        io.close();
                        self.drop_session(io);
                        self.on_failure(io, f);
                    }
                }
            } else {
                if self.input_done && self.loud == 0 {
                    break;
                }
                if self.input_done && self.final_tries == 0 {
                    let why = self.last_error.clone().unwrap_or_else(|| "last words missing".into());
                    self.stop(io, why);
                    continue;
                }
                if self.loud > 0 && io.now() >= self.next_try {
                    self.open(io);
                }
            }
            io.backlog(self.unsent());
        }
        self.flush_carry(io);
        io.emit(Event::Interim(String::new()));
        if !self.stopped {
            self.state(io, "idle", None, None);
        }
        self.outcome(false)
    }

    fn outcome(&self, cancelled: bool) -> Outcome {
        let mut failure = self.failure.clone();
        if failure.is_none() && self.lost_blocks > 0 {
            failure = Some(format!("{:.1} s of audio got no answer", self.lost_blocks as f64 / 10.0));
        }
        Outcome { text: self.text.clone(), failure, cancelled, audio_secs: self.next_pos as f64 / RATE as f64 }
    }

    fn state(&self, io: &mut impl Io, state: &'static str, attempt: Option<u32>, detail: Option<String>) {
        let key = matches!(state, "open" | "retrying" | "failed").then_some(self.key);
        io.emit(Event::State { state, key, attempt, detail });
    }

    fn captured(&self) -> u64 {
        self.base + self.pending.len() as u64
    }

    fn at(&self, seq: u64) -> &Held {
        &self.pending[(seq - self.base) as usize]
    }

    fn unsent(&self) -> usize {
        if self.loud == 0 {
            return 0;
        }
        let from = self.sess.as_ref().map_or(self.base, |s| s.next);
        (self.captured() - from) as usize
    }

    // ---- input ---------------------------------------------------------------------------------

    fn take_input(&mut self, io: &mut impl Io, wait: bool) {
        if self.input_done {
            if wait {
                io.sleep(TICK);
            }
            return;
        }
        let mut wait = wait;
        for _ in 0..2_000 {
            match io.input(wait) {
                None => return,
                Some(Input::End) => {
                    self.input_done = true;
                    return;
                }
                Some(Input::Pause) => self.on_pause(),
                Some(Input::Block(b)) => self.push(b),
            }
            wait = false;
        }
    }

    fn on_pause(&mut self) {
        let at = self.captured();
        let open = self.sess.as_ref().is_some_and(|s| s.ending.is_none());
        if (open || at > self.base) && self.marks.back().is_none_or(|&m| m < at) {
            self.marks.push_back(at);
        }
        self.quiet_in = self.quiet_in.max(PARAGRAPH_BLOCKS);
    }

    fn push(&mut self, b: Block) {
        if b.pcm.is_empty() {
            return;
        }
        let para = !b.quiet && self.quiet_in >= PARAGRAPH_BLOCKS;
        self.quiet_in = if b.quiet { self.quiet_in + 1 } else { 0 };
        let len = b.pcm.len() as u64;
        if !b.quiet {
            self.loud += 1;
        }
        self.pending.push_back(Held { pcm: b.pcm, quiet: b.quiet, level: b.level, pos: self.next_pos, tries: 0, para });
        self.next_pos += len;
        if self.sess.is_none() {
            self.trim_lead_in();
        }
        while self.pending.len() > PENDING_MAX {
            if self.pop_front().is_some_and(|h| !h.quiet) {
                self.lost_blocks += 1;
            }
            self.after_pop();
        }
    }

    fn pop_front(&mut self) -> Option<Held> {
        let h = self.pending.pop_front()?;
        self.base += 1;
        if !h.quiet {
            self.loud -= 1;
        }
        Some(h)
    }

    /// Keeps the marks pointing into `pending` after blocks were dropped from its front.
    fn after_pop(&mut self) {
        let base = self.base;
        while self.marks.front().is_some_and(|&m| m < base) {
            self.marks.pop_front();
        }
        if let Some(s) = self.sess.as_mut() {
            s.next = s.next.max(base);
            if let Some(h) = s.hold_from.as_mut() {
                *h = (*h).max(base);
            }
        }
    }

    /// With no session open, quiet before speech is kept only as a short lead-in.
    fn trim_lead_in(&mut self) {
        if self.sess.is_some() {
            return;
        }
        let quiet = self.pending.iter().take_while(|h| h.quiet).count();
        for _ in LEAD_IN..quiet {
            self.pop_front();
        }
        self.after_pop();
    }

    // ---- sessions ------------------------------------------------------------------------------

    fn open(&mut self, io: &mut impl Io) {
        // Audio that sessions keep leaving unanswered is given up.
        while self.pending.front().is_some_and(|h| h.tries >= MAX_TRIES) {
            if self.pop_front().is_some_and(|h| !h.quiet) {
                self.lost_blocks += 1;
            }
        }
        self.after_pop();
        self.trim_lead_in();
        if self.loud == 0 {
            return;
        }
        let base = self.base;
        // A pause at the very start has nothing before it to end.
        while self.marks.front().is_some_and(|&m| m <= base) {
            self.marks.pop_front();
        }
        if !self.retrying {
            self.state(io, "connecting", None, None);
        }
        match io.connect(self.key) {
            Ok(()) => {
                let now = io.now();
                let resent_to = self.written_to.min(self.captured());
                let resent = (base..resent_to).any(|i| !self.at(i).quiet);
                let seam = resent.then(|| Seam {
                    tail: tail_words(&self.text, SEAM_WORDS),
                    upto: resent_to,
                    held: std::mem::take(&mut self.carry),
                });
                self.flush_carry(io);
                self.sess = Some(Sess {
                    opened: now,
                    first_pos: self.pending[0].pos,
                    next: base,
                    sent_samples: 0,
                    quiet_run: 0,
                    last_words: now,
                    answered: false,
                    heard_words: false,
                    unanswered: None,
                    unanswered_loud: 0,
                    interim: String::new(),
                    carried: Vec::new(),
                    slid: false,
                    activity_end: None,
                    go_away_by: None,
                    hold_from: None,
                    ending: None,
                    seam,
                });
                self.retrying = false;
                self.state(io, "open", None, None);
            }
            Err(f) => self.on_failure(io, f),
        }
    }

    /// One turn with a session open: send, read one message, check the session. Returns
    /// `Some(answered)` when the session is finished and should be closed; `answered` is false
    /// when some of its audio got no words and will be sent again.
    fn step(&mut self, io: &mut impl Io) -> Result<Option<bool>, Failure> {
        if self.sess.as_ref().is_some_and(|s| s.ending.is_none()) {
            let now = io.now();
            self.feed(io, now)?;
        }
        let ending = self.sess.as_ref().is_some_and(|s| s.ending.is_some());
        match io.read() {
            Ok(Some(msg)) => {
                let now = io.now();
                self.on_message(io, msg, now);
            }
            Ok(None) => {}
            // After audioStreamEnd a closed connection is the end of the session.
            Err(_) if ending => return Ok(Some(self.try_close(io, io.now(), true).unwrap_or(false))),
            Err(f) => return Err(f),
        }
        let now = io.now();
        let s = self.sess.as_ref().expect("open session");
        if s.ending.is_none() {
            let stalled = s.unanswered.is_some_and(|t| now.saturating_sub(t) >= STALL) && s.unanswered_loud >= STALL_LOUD;
            if stalled {
                self.mark_unanswered();
                return Err(Failure::Retry("no answer".into()));
            }
            // Caught up: no turn is open, the server answered after the last speech went out and
            // has been quiet since. Everything sent has its words (or was noise); this also ends
            // the lag of guessed covers.
            let next = s.next;
            let caught_up = !s.open_turn() && s.answered && now.saturating_sub(s.last_words) >= GRACE;
            if caught_up && (self.base..next).any(|i| !self.at(i).quiet) {
                self.confirm(next);
                self.check_seam(io);
            }
            return Ok(None);
        }
        Ok(self.try_close(io, now, false))
    }

    /// Sends what may go to the open session and decides whether it ends here.
    fn feed(&mut self, io: &mut impl Io, now: Duration) -> Result<(), Failure> {
        let captured = self.captured();
        let base = self.base;
        let mark = self.marks.front().copied();
        let free = mark.map_or(captured, |m| m.min(captured));
        let input_done = self.input_done;
        let max_speed = self.opt.max_speed;
        let s = self.sess.as_mut().expect("open session");
        let left = s.left(now);
        let searching = s.searching(now);
        let need = quiet_needed(left);
        if searching && need.is_none() && s.hold_from.is_none() {
            s.hold_from = Some(s.next);
        }
        let quiet_cut = |s: &Sess| searching && need.is_some_and(|n| s.quiet_run >= n);
        // How far the audio may go: the pause mark, the held point, and the speed limit.
        let limit = s.hold_from.map_or(free, |h| h.min(free));
        let allowed = ((max_speed * now.saturating_sub(s.opened).as_secs_f64() + SLACK_SECS) * RATE as f64) as u64;
        while !quiet_cut(s) && s.next < limit && s.sent_samples < allowed {
            let b = &self.pending[(s.next - base) as usize];
            s.send(io, b, now)?;
        }

        let kind = if mark == Some(s.next) {
            Some(EndKind::Pause)
        } else if input_done && s.next == captured {
            Some(EndKind::Finish)
        } else if quiet_cut(s) {
            Some(EndKind::Rotate)
        } else if let Some(h) = s.hold_from {
            // The last seconds: cut after the first quiet held block; else, once enough is held
            // or time is up, after the quietest one. A short rest before a pause or the end of
            // the input is simply sent.
            let held = h..free;
            let n = (free - h) as usize;
            let boundary = mark == Some(free) || (input_done && free == captured);
            let level = |i: u64| self.pending[(i - base) as usize].level;
            let cut = if let Some(q) = held.clone().find(|&i| self.pending[(i - base) as usize].quiet) {
                Some(q + 1)
            } else if boundary && n <= HOLD_MAX {
                Some(free)
            } else if n >= HOLD_MAX || left.is_zero() {
                Some(held.min_by(|&a, &b| level(a).total_cmp(&level(b))).map_or(h, |q| q + 1))
            } else {
                None
            };
            match cut {
                Some(cut) => {
                    while s.next < cut {
                        let b = &self.pending[(s.next - base) as usize];
                        s.send(io, b, now)?;
                    }
                    Some(if mark == Some(cut) {
                        EndKind::Pause
                    } else if input_done && cut == captured {
                        EndKind::Finish
                    } else {
                        EndKind::Rotate
                    })
                }
                None => None,
            }
        } else {
            None
        };
        self.heard_to = self.heard_to.max(s.next);

        if let Some(kind) = kind {
            io.send_end()?;
            s.hold_from = None;
            s.ending = Some(Ending { at: now, upto: s.next });
            if kind == EndKind::Pause {
                self.marks.pop_front();
            }
            if kind == EndKind::Rotate {
                self.state(io, "rotating", None, None);
            }
        }
        Ok(())
    }

    fn on_message(&mut self, io: &mut impl Io, msg: ServerMsg, now: Duration) {
        let s = self.sess.as_mut().expect("open session");
        if matches!(msg, ServerMsg::Interim(_) | ServerMsg::Final { .. }) {
            s.last_words = now;
            s.answered = true;
            s.heard_words = true;
            s.unanswered = None;
            s.unanswered_loud = 0;
        }
        match msg {
            ServerMsg::Interim(t) => {
                let t = t.trim().to_string();
                if t != s.interim {
                    s.take_interim(t);
                    io.emit(Event::Interim(s.shown()));
                }
            }
            ServerMsg::Final { text, end } => self.on_final(io, text, end),
            ServerMsg::ActivityEnd(off) => {
                if off.is_some() {
                    s.activity_end = off;
                }
            }
            ServerMsg::GoAway(left) => {
                let by = now + left.unwrap_or(GOAWAY_DEFAULT).saturating_sub(GOAWAY_MARGIN);
                s.go_away_by = Some(s.go_away_by.map_or(by, |b| b.min(by)));
            }
            ServerMsg::Other => {}
        }
    }

    fn on_final(&mut self, io: &mut impl Io, text: String, end: Option<f64>) {
        self.on_final_at(io, text, end, None);
    }

    /// A finished turn; `at`, when given, is where its audio is known to end.
    fn on_final_at(&mut self, io: &mut impl Io, text: String, end: Option<f64>, at: Option<u64>) {
        // Live segments the server moved past: those this turn covers are replaced by it; those
        // before it (or before a turn that ends the open interim) that nothing covered are
        // written ahead of it.
        let s = self.sess.as_mut().expect("open session");
        let shown_before = s.shown();
        let fw: Vec<String> = words(&text).into_iter().map(|w| w.0).collect();
        let ends_interim = s.interim.is_empty() || covers(&fw, &s.interim);
        let mut orphans: Vec<String> = Vec::new();
        if !fw.is_empty() && !s.carried.is_empty() {
            let cov: Vec<bool> = s.carried.iter().map(|c| covers(&fw, c)).collect();
            let upto = match cov.iter().rposition(|&c| c) {
                Some(k) => k + 1,
                None if ends_interim => s.carried.len(),
                None => 0,
            };
            for (seg, c) in s.carried.drain(..upto).zip(cov) {
                if !c {
                    orphans.push(seg);
                }
            }
        }
        if fw.is_empty() || ends_interim {
            s.interim.clear();
            if s.carried.is_empty() {
                s.slid = false;
            }
        }
        orphans.push(text.trim().to_string());
        let text = orphans.into_iter().filter(|t| !t.is_empty()).collect::<Vec<_>>().join(" ");

        let (upto, exact) = match at {
            Some(u) => (u, true),
            None => self.final_covers(end, words(&text).len()),
        };
        self.confirm(upto);
        let t = text.trim();
        let s = self.sess.as_mut().expect("open session");
        // Where the audio of these words ends: known, or somewhere in what was sent.
        let reach = if exact { upto } else { s.next };
        s.activity_end = None;
        let shown_after = s.shown();
        if !shown_before.is_empty() {
            io.emit(Event::Interim(String::new()));
        }
        self.write_final(io, t, reach);
        if !shown_after.is_empty() {
            io.emit(Event::Interim(shown_after));
        }
    }

    fn write_final(&mut self, io: &mut impl Io, t: &str, reach: u64) {
        if t.is_empty() {
            return;
        }
        self.fails = 0;
        self.quota_hits = 0;
        self.final_tries = FINAL_TRIES;
        let paragraph = std::mem::take(&mut self.para);
        let s = self.sess.as_mut().expect("open session");
        if let Some(seam) = s.seam.as_mut() {
            seam.held.push((t.to_string(), paragraph));
            // Written once the session has passed the resent audio, or as soon as it is clear
            // where the new words start.
            let found = matches!(align(&seam.tail, &seam.joined()), Seen::New(_));
            if found || self.base >= seam.upto {
                let seam = self.sess.as_mut().and_then(|s| s.seam.take());
                self.flush_held(io, seam);
            }
            return;
        }
        self.write(io, t, paragraph, reach);
    }

    /// Writes a resent session's kept-back turns once it has passed the resent audio.
    fn check_seam(&mut self, io: &mut impl Io) {
        let base = self.base;
        let passed = self.sess.as_ref().and_then(|s| s.seam.as_ref()).is_some_and(|seam| base >= seam.upto);
        if passed {
            let seam = self.sess.as_mut().and_then(|s| s.seam.take());
            self.flush_held(io, seam);
        }
    }

    /// Adds words to the transcript; their audio ends before block `reach`.
    fn write(&mut self, io: &mut impl Io, t: &str, paragraph: bool, reach: u64) {
        let t = t.trim();
        if t.is_empty() {
            return;
        }
        self.written_to = self.written_to.max(reach);
        let paragraph = paragraph && !self.text.is_empty();
        if !self.text.is_empty() {
            self.text.push_str(if paragraph { "\n\n" } else { " " });
        }
        self.text.push_str(t);
        io.emit(Event::Final { text: t.to_string(), paragraph });
    }

    /// Writes a resent session's kept-back turns without the words that repeat the transcript.
    fn flush_held(&mut self, io: &mut impl Io, seam: Option<Seam>) {
        let Some(seam) = seam else { return };
        let Some(&(_, paragraph)) = seam.held.first() else { return };
        let rest = strip_repeat(&seam.tail, &seam.joined());
        // Undecided words are written whole: a repeat is better than a loss.
        // Kept-back words come from audio sent to some session.
        let reach = self.heard_to;
        self.write(io, &rest, paragraph, reach);
    }

    /// Where the finished turn just received (of `n_words` words) ends (the first block it does
    /// not cover), and whether that is known rather than guessed.
    fn final_covers(&self, end: Option<f64>, n_words: usize) -> (u64, bool) {
        let s = self.sess.as_ref().expect("open session");
        let (lo, hi) = (self.base, s.next);
        if lo >= hi {
            return (hi, true);
        }
        let at_offset = |secs: Option<f64>| -> Option<u64> {
            let secs = secs.filter(|v| v.is_finite() && *v >= 0.0)?;
            let p = s.first_pos + (secs * RATE as f64).round() as u64;
            let last = self.at(hi - 1);
            // Before what is still pending (with half a second of slack), or past what was
            // sent: not an offset into this session's audio.
            if p + RATE / 2 < self.at(lo).pos || p > last.pos + last.pcm.len() as u64 + RATE / 2 {
                return None;
            }
            // Blocks whose middle is before the offset are covered.
            Some((lo..hi).find(|&i| {
                let b = self.at(i);
                b.pos + b.pcm.len() as u64 / 2 > p
            }).unwrap_or(hi))
        };
        match at_offset(end).or_else(|| at_offset(s.activity_end)) {
            Some(i) => (i, true),
            None => (self.guess_cover(lo, hi, n_words), false),
        }
    }

    /// Our own guess when no offset is given. It must not cover more than the turn did (that
    /// audio would be lost after a failure); covering less only means some audio is sent again
    /// and its repeated words are removed. Two lower bounds, and the smaller is taken, so the
    /// guess holds if either does:
    /// * a turn of `n` words spans at least `n` blocks (no one says more than ten words a
    ///   second), counted from its first speech (from `lo` when none is heard);
    /// * a turn ends at a pause, so at the first pause after its first speech at the earliest.
    ///   The server may join phrases across shorter pauses, but it might also cut a long turn
    ///   in the middle of speech, which is why the first bound is needed.
    fn guess_cover(&self, lo: u64, hi: u64, n: usize) -> u64 {
        let Some(first) = (lo..hi).find(|&i| !self.at(i).quiet) else { return (lo + n as u64).min(hi) };
        let by_words = (first + n as u64).min(hi);
        let mut run = 0;
        for i in first + 1..hi {
            if self.at(i).quiet {
                run += 1;
                if run >= PAUSE_BLOCKS {
                    return by_words.min(i + 1 - run as u64);
                }
            } else {
                run = 0;
            }
        }
        lo
    }

    /// Drops the blocks before `upto` from `pending`: their words are in.
    fn confirm(&mut self, upto: u64) {
        let next = self.sess.as_ref().map_or(self.base, |s| s.next);
        let upto = upto.min(next);
        while self.base < upto {
            if let Some(h) = self.pop_front() {
                self.para |= h.para;
            }
        }
        self.after_pop();
    }

    /// After `audioStreamEnd`: whether the session can be closed now (`gone`: the connection
    /// has ended, so nothing more will come). `Some(false)` when it is closed without words for
    /// some of its audio, which is then sent again.
    fn try_close(&mut self, io: &mut impl Io, now: Duration, gone: bool) -> Option<bool> {
        let s = self.sess.as_ref().expect("open session");
        let e = s.ending.expect("ending session");
        let since_end = now.saturating_sub(e.at);
        let idle = now.saturating_sub(e.at.max(s.last_words));
        let open_turn = s.open_turn();
        let leftover = (self.base..e.upto).filter(|&i| !self.at(i).quiet).count();
        // Speech-like audio that got no words: noise, when the server has given words since it
        // went out, or it is short and the server is answering at all (this session gave words,
        // or another session was already sent this audio and gave none for it).
        let noise = s.answered
            || (leftover <= NOISE_BLOCKS
                && (s.heard_words || (self.base..e.upto).all(|i| self.at(i).quiet || self.at(i).tries > 0)));
        if !open_turn && leftover == 0 {
            if !gone && idle < SETTLE {
                return None;
            }
            self.confirm(e.upto);
            return Some(true);
        }
        // The end of the recording: this session heard all of it, in context, and has given its
        // words. What it left without words is breath or room noise; sending it again to a fresh
        // session only makes stopping slow and ends in a warning.
        // It must have been answering right up to the stop, and the rest must be short, so a
        // session that stopped answering still has its audio sent again.
        let finish = self.input_done && e.upto == self.captured();
        let answering = s.heard_words && e.at.saturating_sub(s.last_words) <= END_ANSWERED;
        let noise = noise || (finish && answering && leftover <= END_NOISE_BLOCKS);
        if !open_turn && (gone || idle >= GRACE) && noise {
            self.confirm(e.upto);
            return Some(true);
        }
        // A turn the server leaves open: what it showed live is its best text for that audio.
        // Taking it beats waiting longer or sending the audio again to a fresh session.
        // Not when the connection has gone: words still on their way would be missed, so that
        // audio is sent again as before.
        if open_turn && !gone && (idle >= OPEN_TURN_WAIT || since_end >= FLUSH_WAIT) {
            return Some(self.commit_open_turn(io, e.upto));
        }
        if !gone && since_end < FLUSH_WAIT {
            return None;
        }
        self.mark_unanswered();
        Some(false)
    }

    /// Writes the open turn's live words as finished; its audio ends before block `upto`.
    fn commit_open_turn(&mut self, io: &mut impl Io, upto: u64) -> bool {
        let s = self.sess.as_mut().expect("open session");
        let text = s.shown();
        s.interim.clear();
        s.carried.clear();
        s.slid = false;
        io.emit(Event::Interim(String::new()));
        self.on_final_at(io, text, None, Some(upto));
        self.confirm(upto);
        true
    }

    fn mark_unanswered(&mut self) {
        let next = self.sess.as_ref().map_or(self.base, |s| s.next);
        let n = (next - self.base) as usize;
        for h in self.pending.iter_mut().take(n) {
            h.tries = h.tries.saturating_add(1);
        }
    }

    fn after_close(&mut self, io: &mut impl Io, answered: bool) {
        let Some(mut s) = self.sess.take() else { return };
        if s.open_turn() {
            io.emit(Event::Interim(String::new()));
        }
        self.end_seam(io, s.seam.take());
        self.check_carry(io);
        if !answered && self.input_done {
            self.final_tries = self.final_tries.saturating_sub(1);
        }
        self.next_try = io.now();
        self.trim_lead_in();
        if self.loud == 0 && !self.input_done {
            self.state(io, "waiting", None, None);
        }
    }

    /// A session lost on the way: the rest of its audio waits for the next session, and so do
    /// its kept-back turns while their repeat is unresolved.
    fn drop_session(&mut self, io: &mut impl Io) {
        if let Some(mut s) = self.sess.take() {
            if s.open_turn() {
                io.emit(Event::Interim(String::new()));
            }
            self.end_seam(io, s.seam.take());
            self.check_carry(io);
        }
    }

    /// A session ends with turns kept back. When it has passed its resent audio, or it is clear
    /// what in them is new, that is written. Otherwise they stay kept back for the next session,
    /// whose words are compared together with them.
    fn end_seam(&mut self, io: &mut impl Io, seam: Option<Seam>) {
        let Some(seam) = seam else { return };
        if self.base >= seam.upto || align(&seam.tail, &seam.joined()) != Seen::Undecided {
            self.flush_held(io, Some(seam));
        } else {
            self.carry = seam.held;
        }
    }

    /// Writes the carried turns once nothing still to be sent can repeat them.
    fn check_carry(&mut self, io: &mut impl Io) {
        let resent_speech = (self.base..self.written_to.min(self.captured())).any(|i| !self.at(i).quiet);
        if !self.carry.is_empty() && !resent_speech {
            self.flush_carry(io);
        }
    }

    /// Writes the carried turns, without the words that repeat the transcript.
    fn flush_carry(&mut self, io: &mut impl Io) {
        if self.carry.is_empty() {
            return;
        }
        let held = std::mem::take(&mut self.carry);
        self.flush_held(io, Some(Seam { tail: tail_words(&self.text, SEAM_WORDS), upto: 0, held }));
    }

    fn on_failure(&mut self, io: &mut impl Io, f: Failure) {
        self.trim_lead_in();
        let now = io.now();
        self.attempts += 1;
        let detail = match f {
            Failure::Key { kind, detail } => {
                io.emit(Event::KeyProblem { key: self.key, kind, detail: detail.clone() });
                if kind == "quota" {
                    self.rest[self.key] = now + QUOTA_REST;
                    self.quota_hits += 1;
                    if self.quota_hits > QUOTA_HITS_MAX {
                        self.stop(io, format!("{kind}: {detail}"));
                        return;
                    }
                } else {
                    self.dead[self.key] = true;
                }
                if !self.next_key(now) {
                    self.stop(io, format!("{kind}: {detail}"));
                    return;
                }
                self.fails = 0;
                self.next_try = now.max(self.rest[self.key]);
                format!("{kind}: {detail}")
            }
            Failure::Fatal(detail) => {
                self.stop(io, detail);
                return;
            }
            Failure::Retry(detail) => {
                self.fails += 1;
                if self.fails >= FAILS_PER_KEY && self.opt.keys > 1 && self.next_key(now) {
                    self.fails = 1;
                }
                let wait = BACKOFF[(self.fails.saturating_sub(1) as usize).min(BACKOFF.len() - 1)];
                self.next_try = (now + Duration::from_secs(wait)).max(self.rest[self.key]);
                detail
            }
        };
        self.retrying = true;
        self.state(io, "retrying", Some(self.attempts), Some(detail.clone()));
        self.last_error = Some(detail);
        if self.input_done {
            self.final_tries = self.final_tries.saturating_sub(1);
        }
    }

    /// Moves to the next usable key: one not resting if there is one, else the one whose rest
    /// ends first. False when every key was refused.
    fn next_key(&mut self, now: Duration) -> bool {
        let n = self.dead.len();
        let order: Vec<usize> = (1..=n).map(|step| (self.key + step) % n).filter(|&i| !self.dead[i]).collect();
        let pick = order
            .iter()
            .copied()
            .find(|&i| self.rest[i] <= now)
            .or_else(|| order.iter().copied().min_by_key(|&i| self.rest[i]));
        match pick {
            Some(i) => {
                self.key = i;
                true
            }
            None => false,
        }
    }

    fn stop(&mut self, io: &mut impl Io, why: String) {
        self.state(io, "failed", None, Some(why.clone()));
        self.failure = Some(why);
        self.stopped = true;
    }
}

/// The last `n` words of `text`.
pub fn tail_words(text: &str, n: usize) -> String {
    let words: Vec<&str> = text.split_whitespace().collect();
    words[words.len().saturating_sub(n)..].join(" ")
}

/// A word for comparing: letters and digits only, lower case.
fn norm(word: &str) -> String {
    word.chars().filter(|c| c.is_alphanumeric()).flat_map(char::to_lowercase).collect()
}

/// The words of `text` for comparing, with where each ends; punctuation alone is skipped.
fn words(text: &str) -> Vec<(String, usize)> {
    let mut out = Vec::new();
    let mut start: Option<usize> = None;
    let mut push = |s: usize, e: usize| {
        let w = norm(&text[s..e]);
        if !w.is_empty() {
            out.push((w, e));
        }
    };
    for (i, c) in text.char_indices() {
        if c.is_whitespace() {
            if let Some(s) = start.take() {
                push(s, i);
            }
        } else if start.is_none() {
            start = Some(i);
        }
    }
    if let Some(s) = start {
        push(s, text.len());
    }
    out
}

/// How a resent session's words relate to the transcript.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Seen {
    /// New words start at this byte of the text (0: all of it is new).
    New(usize),
    /// All of it repeats the transcript.
    Repeat,
    /// Not enough to tell yet.
    Undecided,
}

/// Lines up `text` (a resent session's words) with `tail` (the end of the transcript):
/// * a run of at least [`SEAM_MIN`] words that starts `text` and ends `tail` is a repeat, and
///   what follows it is new (the longest such run is taken);
/// * failing that, the last [`ANCHOR`] words of `tail` found in `text` end the repeat (it began
///   further back, or a word in it was heard differently);
/// * `text` found whole inside `tail`, at least [`ANCHOR`] words of it, is all repeat;
/// * `text` whose start is not in `tail` is new;
/// * anything else (too short, or found in `tail` and then different) is undecided.
pub fn align(tail: &str, text: &str) -> Seen {
    let a: Vec<String> = words(tail).into_iter().map(|w| w.0).collect();
    let b = words(text);
    if b.is_empty() {
        return Seen::Repeat;
    }
    let lcp = |j: usize| a[j..].iter().zip(&b).take_while(|(x, y)| **x == y.0).count();
    let starts: Vec<(usize, usize)> = (0..a.len()).filter(|&j| a[j] == b[0].0).map(|j| (j, lcp(j))).collect();
    let to_end = starts.iter().filter(|&&(j, l)| j + l == a.len() && l >= SEAM_MIN).map(|&(_, l)| l).max();
    if let Some(l) = to_end {
        return if l == b.len() { Seen::Repeat } else { Seen::New(b[l - 1].1) };
    }
    if a.len() >= ANCHOR {
        let anchor = &a[a.len() - ANCHOR..];
        if let Some(j) = b.windows(ANCHOR).position(|w| w.iter().zip(anchor).all(|(x, y)| x.0 == *y)) {
            return Seen::New(b[j + ANCHOR - 1].1);
        }
    }
    let inside = starts.iter().map(|&(_, l)| l).max().unwrap_or(0);
    if inside == b.len() {
        return if inside >= ANCHOR { Seen::Repeat } else { Seen::Undecided };
    }
    if inside >= SEAM_MIN { Seen::Undecided } else { Seen::New(0) }
}

/// `text` without the words that repeat `tail` (see [`align`]); undecided text is kept whole.
pub fn strip_repeat(tail: &str, text: &str) -> String {
    match align(tail, text) {
        Seen::New(i) => text[i..].trim().to_string(),
        Seen::Repeat => String::new(),
        Seen::Undecided => text.trim().to_string(),
    }
}

/// How a new interim text relates to the one before it.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Shift {
    /// The same live text, grown or revised.
    Same,
    /// The old text's words up to this byte were dropped from its start (a sliding window).
    Slide(usize),
    /// The live text started over without finishing the old one.
    Reset,
}

/// Compares two interim texts of one session: the new one continues the old one (`Same`), has
/// dropped the old one's first words and carries on from a later word (`Slide`), or is a short
/// new start that does not continue it (`Reset`). A revision of a word or two is `Same`.
pub fn interim_shift(old: &str, new: &str) -> Shift {
    let a = words(old);
    let b = words(new);
    if a.is_empty() || b.is_empty() {
        return Shift::Same;
    }
    let lcp = |j: usize| a[j..].iter().zip(&b).take_while(|(x, y)| x.0 == y.0).count();
    for j in 0..a.len() {
        if a[j].0 != b[0].0 {
            continue;
        }
        let need = SLIDE_MATCH.min(b.len()).min(a.len() - j);
        let l = lcp(j);
        if need < 2 && a.len() - j > 1 {
            continue;
        }
        if l >= need.max(1) && (j + l == a.len() || l >= SLIDE_MATCH) {
            if j == 0 || need < 2 {
                return Shift::Same;
            }
            return Shift::Slide(a[j - 1].1);
        }
    }
    if a.len() >= RESET_MIN && b.len() * 2 <= a.len() { Shift::Reset } else { Shift::Same }
}

/// Whether a finished turn (its compared words) contains most of `text`'s words, in order.
fn covers(turn: &[String], text: &str) -> bool {
    let t: Vec<String> = words(text).into_iter().map(|w| w.0).collect();
    if t.is_empty() {
        return true;
    }
    if turn.is_empty() {
        return false;
    }
    // Longest common subsequence, one row at a time.
    let mut prev = vec![0usize; turn.len() + 1];
    let mut cur = vec![0usize; turn.len() + 1];
    for w in &t {
        for (j, x) in turn.iter().enumerate() {
            cur[j + 1] = if x == w { prev[j] + 1 } else { prev[j + 1].max(cur[j]) };
        }
        std::mem::swap(&mut prev, &mut cur);
    }
    prev[turn.len()] as f64 >= COVERED * t.len() as f64
}

/// Seconds in a protobuf JSON duration such as `"12.300s"`.
pub fn duration_secs(s: &str) -> Option<f64> {
    s.trim().strip_suffix('s')?.trim().parse::<f64>().ok().filter(|v| v.is_finite() && *v >= 0.0)
}

#[cfg(test)]
mod tests;
