# Meta App Review: Star News Photocard

App: **Star News API** (App ID 1751263832631098). Use case: Facebook Login for Business, which lets Star News editors publish photocards to Pages they manage.

Test URL for reviewers: https://starphotocard.starnewsdigital1.workers.dev/

## Permissions requested

### pages_show_list

**How the app uses it:** After an editor connects Facebook, the app lists the Pages the editor manages, so the editor can choose where a photocard goes. The app shows only Pages where the editor has the "Create content" task. It stores no Page list. It reads the list again before each post.

**Reviewer steps:**
1. Open the test URL.
2. In the Share panel, open the "Facebook Pages" tab and click "Connect Facebook". Log in and allow access.
3. The "Facebook Page" dropdown lists the Pages the account manages.

### pages_read_engagement

**How the app uses it:** Meta requires this permission alongside pages_manage_posts in order to read a Page's name, picture and access token. After a post is published, the app reads its permalink so the editor can open it with "View post". The app reads no other engagement data.

**Reviewer steps:** Use the same steps as for pages_show_list. After posting, click "View post" to open the published post.

### pages_manage_posts

**How the app uses it:** The editor makes a 1080 × 1350 news photocard from a Star News article, then chooses a Page and clicks "Share card". The app uploads the PNG with the caption the editor wrote, as one photo post on that Page. It never posts automatically or on a schedule. Each post needs the editor's click.

**Reviewer steps:**
1. Paste a Star News article link, for example
   `https://starnews.com.bd/information-technology/30642/whatsapp-nirapode-beboharer-niyom.html`.
2. Click "Generate" and wait for "Card ready".
3. In the Share panel, choose a test Page, edit the caption if needed, and click "Share card".
4. "Photocard published. View post" appears. The post is on the Page.
5. Click "Disconnect". This deletes the stored session.

## Data handling (for the Data Use section)

- The access token is stored encrypted (AES-GCM) in Cloudflare KV. The session lasts up to 30 days, and the browser holds only a random session ID in an HttpOnly, Secure cookie.
- No user data is sold, shared or used for ads.
- Deletion: "Disconnect" deletes the session at once. Expired sessions are deleted automatically.
- Privacy policy: https://starnews.com.bd/privacy
- Terms: https://starnews.com.bd/termsconditions

## Screencast checklist (one video covering all three permissions)

Record at 1080p or higher, in English, about 2 minutes, with no secrets on screen.

1. Start logged out of the app: the Share panel shows "Connect Facebook".
2. Click Connect, show the Meta consent screen with the three permissions, then click Continue.
3. Show "Connected to Facebook." and open the Page dropdown (pages_show_list).
4. Generate a card from an article link.
5. Choose a test Page and click "Share card" (pages_manage_posts).
6. Click "View post" and show the post on Facebook (pages_read_engagement).
7. Click "Disconnect".
