# Design: `sandbox.panes_follow_agent`

## Problem

When a session runs in a sandbox, only the agent pane runs inside the
container. The tmux server itself runs on the host: AoE creates the tmux
session on the host and gives the agent pane an explicit `docker exec ...`
command. Panes the user opens by hand (`Ctrl+b c`, splits) inherit tmux's
`default-command`, which is unset, so they spawn the host `$SHELL` and escape
the sandbox.

We want an opt-in setting that makes manually-opened panes land in the same
environment the agent runs in.

## Decision summary

- New boolean `SandboxConfig.panes_follow_agent`, default `false` (opt-in).
- When on and the session is sandboxed, AoE sets the primary tmux session's
  `default-command` to a container shell, so new panes enter the container.
- When the session runs on the host, the flag is a no-op: an unset
  `default-command` already gives a host shell.
- The agent pane is unaffected; see "Why the agent pane is safe" below.

## Why the agent pane is safe

Two independent guarantees, so `default-command` cannot hijack the agent:

1. The agent pane is always created with an explicit command (the
   `docker exec`-wrapped agent command passed to `tmux new-session` via
   `build_create_args`, `src/tmux/session.rs`). An explicit pane command always
   wins over `default-command`, which only fills in for panes created with no
   command.
2. AoE's restart is a full teardown and recreate
   (`restart_with_size_opts` -> `kill_clean` -> `start_with_resume_fallback`,
   `src/session/instance.rs`), which re-passes the agent command explicitly.
   It never relies on `default-command`. Even tmux's own `respawn-pane` with no
   argument re-runs a pane's original stored command, not `default-command`.

So `default-command` exclusively governs panes created by hand.

## Mechanism

At session creation, in the primary start path (`start_with_size_opts`), after
the tmux session exists, when `is_sandboxed() && panes_follow_agent`:

```
tmux set-option -t <session> default-command \
  'docker exec -it -w <container_workdir> <docker_args> <container> /bin/bash'
```

The command string is built by reusing `container.exec_command(...)` together
with the non-secret `docker_args` from `build_docker_env_args`, the same
construction the container-terminal companion uses
(`start_container_terminal_with_size`, `src/session/instance.rs`).

A new helper on `Instance` (working name `apply_pane_follow_command`) builds the
string and runs the `set-option`, called from the primary start path alongside
`apply_session_tmux_options`.

### Secret env handling

`build_docker_env_args` splits container env into two parts:

- `docker_args`: non-secret `-e KEY=value` flags. These already appear on the
  agent's own `docker exec` command line, so they are visible in `ps` today.
- `exports`: secret values, deliberately kept out of process argv by prepending
  shell exports and `exec`-ing.

`default-command` is stored as a tmux session option and is readable via
`tmux show-options`. So the builder includes `docker_args` (no new exposure
beyond `ps`) and excludes `exports`. Manually-opened panes therefore do not
receive secret env vars; the container-terminal companion remains the way to
get a container shell with the full environment. This trade-off is intentional
and documented.

## Scope

- v1 covers the primary agent session only.
- The container-terminal companion session's own extra panes are left as-is.
  Extending the same `default-command` to that session is a trivial follow-up if
  wanted, but it is out of scope here to keep the flag's semantics focused on
  "panes follow the agent".

## Config and profile plumbing

Per the settings mandate in `AGENTS.md`:

- `SandboxConfig.panes_follow_agent: bool` with `#[serde(default)]` in
  `src/session/config.rs`, plus the field in the `Default` impl.
- `SandboxConfigOverride.panes_follow_agent: Option<bool>` in
  `src/session/profile_config.rs`, with merge logic in `merge_configs()`.

## Settings TUI

- `FieldKey::PanesFollowAgent` in `src/tui/settings/fields.rs`.
- A checkbox `SettingField` entry in the sandbox `build_*_fields()`.
- `apply_field_to_global()` and `apply_field_to_profile()` wiring.
- A `clear_profile_override()` case in `src/tui/settings/input.rs`.

## Web dashboard

- A `Checkbox` in the Sandbox tab of `web/src/components/SettingsView.tsx`,
  mirroring the `mount_ssh` toggle. Label: "New panes follow the agent (enter
  the container in sandboxed sessions)".
- A `web/tests/coverage-matrix.json` entry plus a Vitest + RTL + MSW test that
  asserts toggling the checkbox emits `{ sandbox: { panes_follow_agent: true } }`,
  following the `SoundSettings.test.tsx` pattern.

## Tests (Rust)

- Unit test for the `default-command` string builder: sandboxed produces the
  expected `docker exec ... /bin/bash`, secrets are excluded, and host or
  flag-off produces no option.
- Profile-merge test for the `panes_follow_agent` override.

## Docs

- Document the flag in `docs/guides/sandbox.md`.

## Out of scope

- No per-session runtime toggle. The flag is resolved at session creation from
  global plus profile config, consistent with other sandbox defaults.
- No change to the existing `default_terminal_mode` setting, which continues to
  govern only the terminal companion pane.
