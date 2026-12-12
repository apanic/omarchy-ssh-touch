# SSH Touch

An Omarchy bar widget for SSH security keys. Works with YubiKey, Nitrokey, SoloKey
and any other FIDO2 key used as an SSH key (`ed25519-sk` / `ecdsa-sk`).

When `ssh` needs you to touch the key, nothing on screen says so: the key just
blinks, and a command started from a script or an AI agent simply hangs. SSH Touch
makes that visible:

- **In the bar:** the key icon lights up and breathes, with the host that is asking
  (`󰌋 server1`).
- **Notification:** "Touch your security key" with the full ssh command, removed
  again the moment you touch the key or the attempt ends.
- **Popup (click the icon):** the latest requests: host, time, the command, and how
  each ended: ended (ssh stopped waiting), cancelled, or timed out.

Seeing *which command* wants your touch is the point: if the key blinks and the bar
names something you didn't start, don't touch it.

## Using AI agents with SSH

Coding agents (Claude Code, Codex, ...) increasingly run `ssh` for you: checking a
server, restarting a service, deploying. With a plain key file, anything that runs as
your user can use it, the agent included, with nobody watching.

Moving the SSH key onto a security key changes that: every login needs a physical
touch, and no software can press the button. The catch is that an agent's `ssh` runs
without a terminal, so the request is invisible. The key just blinks and the agent
seems stuck.

SSH Touch closes that gap. The bar names the host and the notification shows the exact
command that wants your touch, e.g. `ssh server1 ./deploy.sh`, so you
approve or refuse knowingly:

- **Expected?** Touch the key; the agent continues.
- **Not what you asked for?** Don't touch it. The request times out (or press Ctrl+C
  where it runs) and nothing happens on the server.
- **Afterwards:** the popup keeps a short history of what ended, was cancelled or
  timed out.

A tip for agents: they should batch their work into one `ssh` session where they can,
so you're asked once instead of for every command.

## Works well with

SSH Touch only shows touch requests; it doesn't create or manage keys. For that, see
[FIDO2 Security Key Suite](https://github.com/Erijl/omarchy-fido2-key-suite) and
[Omarchy YubiKey](https://github.com/marselnenaj/omarchy-yubikey), which both mint
`ed25519-sk` SSH keys (and handle system authentication and the lock screen).

## Requirements

- Omarchy with the Quickshell-based shell (4.5+)
- An SSH key on a FIDO2 security key, e.g. `ssh-keygen -t ed25519-sk`
  (needs `libfido2`: `omarchy pkg add libfido2`)
- `jq` and `busctl` (both ship with Omarchy)

## Install

```bash
git clone https://github.com/apanic/omarchy-ssh-touch \
  ~/.config/omarchy/plugins/io.github.apanic.ssh-touch
omarchy bar put io.github.apanic.ssh-touch --section right
```

Point OpenSSH at the bundled askpass helper:

```bash
mkdir -p ~/.local/bin
ln -s ~/.config/omarchy/plugins/io.github.apanic.ssh-touch/ssh-askpass-omarchy ~/.local/bin/

# terminals:
echo 'export SSH_ASKPASS="$HOME/.local/bin/ssh-askpass-omarchy"' >> ~/.bashrc
# the whole desktop (from the next login):
mkdir -p ~/.config/uwsm/env.d
echo 'export SSH_ASKPASS="$HOME/.local/bin/ssh-askpass-omarchy"' > ~/.config/uwsm/env.d/20-ssh-askpass
```

**Turn on `BatchMode` for the hosts that use the security key.** In a terminal, ssh
only hands touch requests to the askpass when BatchMode is on; otherwise it prints
them in the terminal and the bar never hears of them. In `~/.ssh/config`:

```
Host server1 server2
    IdentityFile ~/.ssh/id_ed25519_sk
    BatchMode yes
```

BatchMode also means ssh never prompts in the terminal for those hosts: no password
fallback, and unknown or changed host keys are refused. Add a new host once with
`ssh -o BatchMode=no <host>` first.

Open a new terminal (or log in again) and try `ssh server1 true`.

## Usage

- **Bar:** dimmed key when idle; lit, breathing and naming the host while a touch is
  waiting. Hover for the full command.
- **Click:** the popup with the latest 8 requests.
- Requests made without a terminal (scripts, cron, agents) show up the same way:
  ssh always uses the askpass when it has no terminal.

## How it works

OpenSSH runs `$SSH_ASKPASS` with `SSH_ASKPASS_PROMPT=none` while it waits for a touch,
and stops it with SIGTERM when it stops waiting. The helper `ssh-askpass-omarchy`:

1. reads the waiting `ssh` command line from its parent process,
2. shows the notification and appends a `start` event to
   `$XDG_RUNTIME_DIR/ssh-touch/events.jsonl` (private directory, in RAM, capped at
   200 lines),
3. records `end` as `ended` (SIGTERM from ssh), `cancelled` (Ctrl+C, or ssh exited
   first) or `timeout` (2 minutes).

`ended` is deliberately neutral. SIGTERM only means ssh stopped waiting; it usually
follows a touch, but it does not prove one (ssh also stops the helper when it is killed
or the key errors), and it says nothing about whether the login succeeded. So SSH Touch
never shows a request as confirmed.

The widget watches that file. It does no polling while idle; a 1-second timer runs
only while a request is waiting or the popup is open.

Any other askpass request (passphrase, host key yes/no) is **refused** by the helper,
so a popup can never approve something on your behalf.

## Remove

```bash
rm ~/.config/uwsm/env.d/20-ssh-askpass ~/.local/bin/ssh-askpass-omarchy
# delete the SSH_ASKPASS line from ~/.bashrc, and BatchMode lines you added to ~/.ssh/config
rm -rf ~/.config/omarchy/plugins/io.github.apanic.ssh-touch
rm -rf "$XDG_RUNTIME_DIR/ssh-touch"
```

Then remove the widget from the bar in Omarchy's bar settings (or delete its entry
from `bar.layout` in `~/.config/omarchy/shell.json`).

## Safety

- Command lines are treated as untrusted text: the parser drops malformed lines, caps
  lengths, strips control characters and rejects future timestamps, and every label
  renders as `Text.PlainText` (the bar tooltip is plain text too).
- Nothing leaves the machine; the log lives in RAM and is gone after a reboot.
- No network access, no privilege escalation, no background processes while idle.

## Development

```bash
node --test tests/                         # parser tests
omarchy plugin validate .
omarchy agent look plugin .                # render the bar widget
```

Translations: English and Swedish in `i18n/`; other languages fall back to English.
Contributions of more languages are welcome.

## License

MIT
