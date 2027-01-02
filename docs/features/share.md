# Share Tool

> Sources: Internal, 2026-05-03
> Updated: 2026-05-03

## What it is

A direct, private channel between two of your own devices. Open `/share/` on both, and you can send passwords, notes, or files between them — without anything passing through a cloud service, email, or chat app.

Route: `/share/`.

## Modes

**Text** — freeform message, Shift+Enter for new lines, Enter to send.

**Secret** — input is masked while typing. The received message arrives blurred on the other side, with Copy and Hold-to-reveal buttons. Designed for passwords and tokens.

**Files** — attach one or more files. Images, video, and audio show inline previews. Text files show a preview of the first few lines. Anything else gets a download button. Drag-and-drop also works.

## Connection model

Two ways to connect:

- **First time / new device:** One device starts a session (QR code appears). The other scans it. The host approves the connection and can remember the device.
- **Trusted device:** After first setup, devices recognise each other. One device picks the other from the list and the other accepts, so there is no scanning. A remembered device comes in without asking. That works one way: the other side chooses for itself.

The guest asks to join with its half of the WebRTC handshake. The host answers after the approval, and only then does the guest learn anything about the connection of the host. Each side gets a key for the session from the server, and the server forgets the session once the two are connected.

Devices that remember each other share a secret, which they exchange over the direct connection. Each signs its half of the next handshake with it (`pairing.ts`). All time limits are in `TIME_LIMITS` in `share.svelte.ts`.

After an outage the two connect again without asking (`recover()` in `share.svelte.ts`). Once connected, the host sends the guest a random name and a secret over the direct connection. The host opens a new session directed to that name, the guest looks for it, and both sign the new handshake with the secret. Neither is stored. Each text is confirmed by the other side, and is sent again after an outage when it was not. A side that leaves on purpose sends `bye`, so the other does not wait for it.

A refresh works the same way. The page that closes sends `away`, and the other side waits a minute for it. The tab keeps what it needs in `sessionStorage`: the name, the secret and the ordinary texts. That is read once, and is worth nothing after 10 minutes.

Files go in binary frames of 64 KB with the id of the file in front, so several can be on their way at the same time. The sender shows "Arrived" when the other side says that all bytes are there. The receiver hands each 16 MB to the browser, which can keep it out of memory.

Only the connection handshake touches the server (a small signaling blob, valid for 10 minutes). All messages and files go directly device-to-device over WebRTC and are not stored. The privacy policy names these periods: change both together.

## Known limitations

- Both devices need `/share/` open at the same time.
- No history, apart from a refresh. After the connection ends, messages and received files stay on screen until you start again or close the page.
- A lost connection comes back by itself for 10 minutes, as long as both pages stay open. A file that was on its way has to be sent again.
- After a refresh of the page, ordinary texts are still there. Secret texts and files are not.
- After closing the page, start a new session.
- Works best on the same WiFi network. Mobile data connections may fail on restrictive networks (no relay server).
