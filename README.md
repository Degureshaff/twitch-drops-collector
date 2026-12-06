# Twitch Drops Auto Collector

Current repository contains the Render API (root) and the Opera GX extension (extension/).

## Install Opera GX extension v4.1
1. Open `opera://extensions`.
2. Enable Developer mode.
3. Click **Load unpacked**.
4. Select the `extension` folder from this repository.
5. Open the extension and choose **Connect Twitch**. Complete the activation in the separate tab and leave that tab open until success is shown.

## Twitch Developer app
The extension uses the public Client ID in `extension/config.js`. In Twitch Developer Console, the app must be registered as a **Public** client for Device Code Grant. Do not put a Client Secret in this repository or in the extension.

## Current implementation status
- [x] Opera extension manifest and popup UI
- [x] Separate authorization tab, so closing the popup does not stop device-code polling
- [x] Twitch Device Code Grant request with the required scopes field
- [x] Store access/refresh tokens and Twitch profile in extension-local storage
- [x] Validate saved access token on next opening
- [x] Attempt refresh of expired access tokens and store the newly rotated refresh token
- [ ] Real Drops campaign discovery
- [ ] Reliable viewer progress tracking and reward claiming
- [ ] Cloud playback / campaign queue

The current extension is an authorization/dashboard foundation. It does **not** yet automatically watch streams or claim Drops. Twitch does not provide a general Helix endpoint that lists every campaign available to a viewer and exposes their watch progress.

## Render API
The existing root `server.js` remains unchanged. Its task and campaign arrays are in-memory only and reset when the service restarts. Render Free is not suitable for always-on remote browser playback.
