REWARD VIDEOS ON YOUR OWN WEBSITE

1. In Ascent Academy open Reward vault > "Copy website secret". Never share it or put it in the page.
2. PHP hosting (Hostinger): upload stream.php and the videos folder to your site, then paste the secret into stream.php.
   Put your .mp4 files in the videos folder. The .htaccess there stops anyone opening the files directly.
3. Node hosting: use verify.js (example inside).
4. In the vault choose Add reward > "On my own website" and enter the address, for example
   https://activeviewpoint.com/stream.php?file=movie1.mp4
5. Students never see this address. After they unlock, the site adds a link valid for 4 hours tied to that student.
   Opening the plain address, or an old/copied link, shows "Locked".

IF YOUR WEBSITE IS ON NETLIFY (netlify-video-site folder)
1. Create or choose a Netlify site that only holds videos (do not reuse the Ascent Academy site).
2. In Netlify: Site configuration > Environment variables > add REWARD_SECRET = the secret copied from the vault.
3. Put videos in netlify-video-site/videos and deploy the whole folder (drag and drop works).
4. In the vault choose "On a website I own", play as "Direct video file", address:
   https://YOUR-SITE.netlify.app/videos/movie1.mp4
Anyone opening that address without a valid link gets "Locked", including the deploy-preview addresses.
Netlify's free plan has monthly bandwidth limits, so many students watching long videos can use it up quickly.
