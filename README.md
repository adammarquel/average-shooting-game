# AVERAGE SHOOTING GAME

## 1. Set up Firebase (free Spark plan)
1. At console.firebase.google.com, create a project.
2. Build > Authentication > Get started > enable **Google** sign-in provider. Add your GitHub Pages domain under Authentication > Settings > Authorized domains.
3. Build > Realtime Database > Create database (locked mode).
4. Paste `database.rules.json` into the database **Rules** tab and publish.
5. Project settings > Your apps > add a **Web** app. Copy its values into `config.js`
   (copy `databaseURL` from the Realtime Database page if it is missing).
6. Authentication > Settings > Authorized domains > add `YOURNAME.github.io`.

## 2. Put it on GitHub
1. Create a repository and upload every file in this folder.
2. Settings > Pages > Deploy from a branch > `main`, `/ (root)`.
3. Open the link GitHub shows (it can take a few minutes).

## 3. Make yourself admin
1. Open your site, go to Settings in the game and copy "Your player ID".
2. Put it in `config.js` (adminUid) and in the database rules (replace PASTE_ADMIN_UID). Publish both.
3. Reload, then log in under Settings.

The ID belongs to that browser. Clearing site data gives you a new one.


## Party chat and voice chat
- Party members see a live text chat after creating or joining a party.
- Voice chat uses browser microphone access and WebRTC peer connections. Host the game on HTTPS (GitHub Pages is HTTPS), allow microphone access, and have party members enable voice chat.
- Publish the updated `database.rules.json` rules in Firebase Realtime Database. The new `partyChat` and `partySignals` paths are required for messaging and WebRTC signaling.
- Voice connectivity depends on network/NAT conditions. The included public STUN server helps with many connections; some networks may require a TURN relay, which is not included.


## Google accounts, usernames and friend requests
- On a new device, enter a username first, then choose Continue with Google. Firebase Authentication securely manages the Google session; this game does not store Google passwords.
- Returning players are automatically recognized by Firebase Authentication. Usernames are reserved in `usernames` and searchable through `usernameLookup`.
- Friend requests appear in the recipient's Friends tab and can be accepted or declined. Accepted friendships are stored for both accounts under `friends`.
- Publish the full updated `database.rules.json` in Realtime Database Rules. Existing anonymous-only accounts will need to sign in with Google; their old anonymous UID is not automatically linked to the Google account.
