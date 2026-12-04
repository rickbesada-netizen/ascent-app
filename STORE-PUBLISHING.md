# Publishing Self-Development School to Google Play and the Apple App Store

Both apps open your live website (selfdevelopmentschool.netlify.app), so website updates reach the apps
without a new store release. You only re-release when you change the app shell, icon or version.
Fees and rules below were correct when written; confirm them on the store sites before paying.

## 0. Do these first (website side)
1. Supabase SQL Editor: run `20-delete-account.sql` (stores require in-app account deletion).
2. Replace `[SCHOOL LEGAL NAME]`, `[SUPPORT EMAIL]`, `[COUNTRY]` in `privacy.html`, `terms.html`, `support.html`,
   `delete-account.html`. Deploy the site. Your policy URL becomes `https://selfdevelopmentschool.netlify.app/privacy.html`.
3. Create a test student and a test teacher account. Stores' reviewers need a working login (see section 4).

## 1. Google Play (Android)
You do: create a Google Play Console developer account (one-time fee, about US$25, ID verification; new personal
accounts may need a closed test with testers for a set period before production, so start early).
1. Make the upload key (once, on any computer with Java):
   `keytool -genkeypair -v -keystore upload.jks -alias upload -keyalg RSA -keysize 2048 -validity 10000`
   KEEP upload.jks AND ITS PASSWORDS SAFE (back it up somewhere other than GitHub). Play App Signing protects you if lost, but recovery needs a support request.
2. Base64 it: `base64 -w0 upload.jks` (Mac: `base64 -i upload.jks`).
3. GitHub repo -> Settings -> Secrets and variables -> Actions, add:
   `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` (upload), `ANDROID_KEY_PASSWORD`.
4. Actions -> **Release to stores** -> Run workflow (platforms: android). Download `android-release-aab`.
5. Play Console -> Create app -> Production (or Testing first) -> upload the .aab, choose Play App Signing (default).
6. Fill: store listing (see `store-listing.md`), Privacy policy URL, **Data safety**, Content rating questionnaire,
   Target audience (if under 13 are included, "Designed for Families" rules apply: read them first), App access (login details), Data deletion URL (`delete-account.html`).
7. Submit for review.

## 2. Apple App Store (iPhone)
You do: join the Apple Developer Program (about US$99 per year; individuals or organisations; organisations need a D-U-N-S number).
1. developer.apple.com -> Identifiers -> create App ID `com.selfdevelopmentschool.app`.
2. App Store Connect -> My Apps -> New App with that bundle ID.
3. Create an **Apple Distribution** certificate (needs a Mac once: Keychain Access -> Certificate Assistant -> Request a Certificate, upload, download, export as .p12 with a password).
4. Create an **App Store** provisioning profile for the App ID using that certificate; download it.
5. App Store Connect -> Users and Access -> Integrations -> create an API key (App Manager). Note Key ID, Issuer ID, download the .p8 once.
6. GitHub secrets: `IOS_DIST_CERT_BASE64` (base64 of .p12), `IOS_DIST_CERT_PASSWORD`, `IOS_PROFILE_BASE64` (base64 of .mobileprovision),
   `IOS_TEAM_ID`, `APPSTORE_KEY_ID`, `APPSTORE_ISSUER_ID`, `APPSTORE_KEY_P8` (the .p8 file's text).
7. Run **Release to stores** (platforms: ios). The build uploads to TestFlight. Test it on a real iPhone via TestFlight.
8. In App Store Connect: listing, screenshots, App Privacy answers, age rating, review login, then Submit for Review.
This iOS workflow could not be tested here (no Mac or Apple account). Expect to adjust it on first run.

## 3. The big risk: Apple rejects "just a website" apps (guideline 4.2)
Apple often rejects apps that only wrap a site. To improve your chances, add real native features before submitting
(push notifications for assignment due dates and grades, offline screen, biometric sign-in, native share).
Tell me which one and I will add it. Google Play is more lenient but still wants a working, useful app.
Also: Apple's rule 3.1.1 says digital content unlocked with real money must use in-app purchase. Your rewards use earned points only, never money, which is fine. Do not add any paid unlocks without checking.

## 4. Review login
Give both stores a demo student account (and mention it is a school app). Put email and password in "App access" (Google) and "Sign-in information" (Apple).
Use a throwaway account and reset the password after approval.

## 5. Updating later
Bump nothing by hand: each workflow run raises the build number automatically; change "version_name" for a visible version.
