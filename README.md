# Call of Huddy

## 1. Set up Firebase (free Spark plan)
1. At console.firebase.google.com, create a project.
2. Build > Authentication > Get started > enable **Anonymous**.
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
