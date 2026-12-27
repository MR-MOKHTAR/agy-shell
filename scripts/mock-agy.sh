#!/usr/bin/env bash
# Mock of the Antigravity CLI (`agy`) headless mode, for testing Scribely Studio
# without a real install. Use it from the app by setting the agy path in
# Settings to the absolute path of this file, or via `cargo test`.
#
# Behaviour is chosen by a marker inside the prompt:
#   (none)         streams a Persian answer and a SUCCESS result
#   MOCK:tool      emits a tool step (view_file) before answering
#   MOCK:error     ERROR result and exit code 1
#   MOCK:crash     no JSON at all, message on stderr, exit code 3
#   MOCK:garbage   non-JSON stdout lines mixed with events
#   MOCK:slow      streams slowly (~10s); SIGINT -> INTERRUPTED result
#   MOCK:stubborn  ignores SIGINT (to exercise the hard-kill fallback)
#   MOCK:empty     exits 0 without any response
#
# With `--input-format stream-json`, the prompt is read as one JSON line on
# stdin and the answer reports how many bytes were received.
set -u

case "${1:-}" in
  --version) echo "agy 0.0.0-mock"; exit 0 ;;
  models)
    printf '%s\n' \
      "gemini-4-neon-high            Gemini 4 Neon (High)" \
      "gemini-3.8-flash-medium       Gemini 3.8 Flash (Medium)" \
      "...and 3 more"
    exit 0 ;;
esac

prompt=""
stdin_mode=0
while [ $# -gt 0 ]; do
  case "$1" in
    -p|--print) prompt="${2:-}"; shift 2 ;;
    --input-format) [ "${2:-}" = "stream-json" ] && stdin_mode=1; shift 2 ;;
    *) shift ;;
  esac
done

if [ "$prompt" = "/usage" ]; then
  printf '%s\n' '{"conversation_id":"","status":"SUCCESS","response":"Gemini Models\tWeekly Limit Remaining\t90%\t2026-12-08T07:31:02Z","duration_seconds":0,"num_turns":0,"usage":{"input_tokens":0,"output_tokens":0,"thinking_tokens":0,"cache_read_tokens":0,"total_tokens":0},"command":{"name":"usage","data":{"description":"Within each group, models share a weekly limit and a 5-hour limit.","groups":[{"name":"Gemini Models","description":"Models within this group: Gemini 4 Neon, Gemini 4 Carbon, Gemini 4 Hydrogen, Orchestrator (Neon), Orchestrator (Carbon), Orchestrator (Argon)","buckets":[{"id":"gemini-weekly","name":"Weekly Limit Remaining","description":"You have used some of your weekly limit.","window":"weekly","remaining_fraction":0.8953,"reset_time":"2026-12-08T07:31:02Z"},{"id":"gemini-5h","name":"Five Hour Limit Remaining","description":"You have used some of your 5-hour limit.","window":"5h","remaining_fraction":0.6119,"reset_time":"2026-12-01T17:31:02Z"}]},{"name":"Claude and GPT models","description":"Models within this group: Claude Opus 5.5, Claude Sonnet 5.5","buckets":[{"id":"3p-weekly","name":"Weekly Limit Remaining","description":"Weekly limit.","window":"weekly","remaining_fraction":0.0358,"reset_time":"2026-12-04T16:01:36Z"},{"id":"3p-5h","name":"Five Hour Limit Remaining","description":"Five hour limit exhausted.","window":"5h","remaining_fraction":0,"reset_time":"2026-12-01T17:46:14Z"}]}]}}}'
  exit 0
fi

stdin_bytes=0
if [ "$stdin_mode" = 1 ]; then
  IFS= read -r prompt || true
  stdin_bytes=$(printf '%s' "$prompt" | wc -c | tr -d ' ')
  case "$prompt" in
    *'"event":"user"'*) ;;
    *) echo '{"event":"result","result":{"status":"ERROR","response":"","error":"Message missing the event field"}}'
       exit 1 ;;
  esac
fi

CID="00000000-0000-4000-8000-000000000000"
emit() { printf '%s\n' "$1"; }
delta() {
  emit "{\"event\":\"step_update\",\"step_update\":{\"conversation_id\":\"$CID\",\"step_index\":2,\"state\":\"ACTIVE\",\"step_type\":\"agent_response\",\"text_delta\":\"$1\"}}"
}
result() { # status response [error]
  local err=""
  [ -n "${3:-}" ] && err=",\"error\":\"$3\""
  emit "{\"event\":\"result\",\"result\":{\"conversation_id\":\"$CID\",\"status\":\"$1\",\"response\":\"$2\"$err,\"duration_seconds\":0.4,\"num_turns\":1,\"usage\":{\"input_tokens\":120,\"output_tokens\":24,\"thinking_tokens\":0,\"cache_read_tokens\":0,\"total_tokens\":144}}}"
}

case "$prompt" in *MOCK:crash*)
  echo "agy: not authenticated; run \`agy\` once interactively" >&2
  exit 3 ;;
esac

emit "{\"event\":\"init\",\"conversation_id\":\"$CID\",\"init\":{\"cwd\":\"$PWD\",\"model\":\"mock-model\",\"permission_mode\":\"request-review\"}}"
emit "{\"event\":\"step_update\",\"step_update\":{\"conversation_id\":\"$CID\",\"step_index\":0,\"state\":\"DONE\",\"step_type\":\"user_input\"}}"

case "$prompt" in
  *MOCK:error*)
    result "ERROR" "" "model quota exceeded"
    exit 1 ;;
  *MOCK:empty*)
    exit 0 ;;
  *MOCK:garbage*)
    emit "warming up..."
    delta "سلام"
    emit "[1, 2, 3]"
    result "SUCCESS" "سلام"
    exit 0 ;;
  *MOCK:tool*)
    emit "{\"event\":\"step_update\",\"step_update\":{\"conversation_id\":\"$CID\",\"step_index\":1,\"state\":\"ACTIVE\",\"step_type\":\"tool_call\",\"tool_name\":\"view_file\",\"tool_info\":{\"name\":\"view_file\",\"parameters\":{\"AbsolutePath\":\"/tmp/a.txt\"}}}}"
    emit "{\"event\":\"step_update\",\"step_update\":{\"conversation_id\":\"$CID\",\"step_index\":1,\"state\":\"DONE\",\"step_type\":\"tool_call\",\"tool_name\":\"view_file\",\"duration_seconds\":0.1}}"
    ;;
  *MOCK:slow*)
    trap 'result "INTERRUPTED" "" "interrupted by user"; exit 130' INT
    for i in $(seq 1 20); do delta "بخش $i. "; sleep 0.5; done
    result "SUCCESS" "پایان"
    exit 0 ;;
  *MOCK:stubborn*)
    trap '' INT
    for i in $(seq 1 60); do delta "."; sleep 0.5; done
    exit 0 ;;
esac

if [ "$stdin_mode" = 1 ]; then
  delta "stdin:$stdin_bytes"
  result "SUCCESS" "stdin:$stdin_bytes"
  exit 0
fi

echo "mock agy: answering" >&2
for part in "این " "یک " "پاسخ " "**آزمایشی** " "است."; do delta "$part"; sleep 0.05; done
result "SUCCESS" "این یک پاسخ **آزمایشی** است."
exit 0
