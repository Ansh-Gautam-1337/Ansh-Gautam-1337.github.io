# ansh@gautam: portfolio

A penetration tester's portfolio built like an engagement: recon → enumeration → exploitation → privilege escalation → persistence → exfiltration. Plain HTML, CSS and JavaScript. No frameworks, no build step, no third-party requests.

## Run it locally

You need Python 3 (already installed on this machine).

```powershell
cd path\to\this\folder
python serve.py
```

Open http://127.0.0.1:8080. Stop with `Ctrl+C`.

`serve.py` sends the same security headers as production and serves the custom 404 page, so what you test is what ships.

To test on your phone (same Wi-Fi): `python serve.py --lan`, then open the address it prints.

> Don't double-click `index.html`. Over `file://` the cookie challenge and the shell's `curl` can't work. Always use the server.

## Before you publish: one find-and-replace

The site assumes it will live at `https://ansh-gautam-1337.github.io/`. If you use a different domain, replace that string everywhere:

```powershell
Get-ChildItem -Recurse -Include *.html,*.txt,*.xml | ForEach-Object { (Get-Content $_ -Raw) -replace 'https://ansh-gautam-1337.github.io', 'https://YOUR-DOMAIN' | Set-Content $_ -NoNewline -Encoding utf8 }
```

Files that contain it: `index.html` (canonical, Open Graph, JSON-LD), `robots.txt`, `sitemap.xml`, `.well-known/security.txt`.

Also update the project links in `index.html` (search for `github.com/Ansh-Gautam-1337`) to point at the actual repos once they're public.

## Deploy (pick one)

### GitHub Pages (free, matches your GitHub handle)
1. Create a repo named exactly `Ansh-Gautam-1337.github.io`.
2. Upload everything in this folder, **including** `.nojekyll` and `.well-known/` (without `.nojekyll`, GitHub hides `.well-known`).
3. Settings → Pages → Deploy from branch → `main` / root.
4. Live at `https://ansh-gautam-1337.github.io` in about a minute.

GitHub Pages can't send custom headers, so `_headers` and `vercel.json` are ignored there. Everything still works.

### Cloudflare Pages or Netlify (recommended: real security headers)
Drag this folder into the dashboard (Netlify: "Deploy manually"; Cloudflare: Pages → Upload assets). Both read `_headers`, so the site ships with a strict CSP, HSTS and friends. Then check it on https://securityheaders.com: it should grade **A+**. A pentester whose own site scores A+ is a detail people notice.

### Vercel
`vercel.json` carries the same headers. Import the folder or repo and deploy with no framework preset.

## After it's live
1. Google Search Console → add the domain → submit `sitemap.xml`.
2. Bing Webmaster Tools → import from Search Console (one click).
3. Test the LinkedIn preview at https://www.linkedin.com/post-inspector/ before posting.
4. Add the URL to your LinkedIn profile (Contact info + Featured), GitHub profile and TryHackMe bio.

## The CTF

Solutions are in `CTF-SOLUTIONS.md`. **Don't upload that file**: on GitHub Pages the whole repo is public.

## Files

```
index.html               the page
404.html                 custom not-found page
internal/index.html      flag 2 (linked from robots.txt only)
.well-known/security.txt RFC 9116 contact file, flag 4
robots.txt, sitemap.xml, humans.txt
assets/css/style.css
assets/js/core.js        flags, hashing, storage, toasts, the cookie
assets/js/scene-gl.js    the 3D attack graph in raw WebGL (drag to orbit, click to ping)
assets/js/scene.js       2D canvas fallback if WebGL is unavailable
assets/js/fx.js          3D extruded name, target-lock cursor, HUD rail, prompts, reveals
assets/js/lab.js         WAF, password and homograph labs
assets/js/terminal.js    the shell
assets/js/main.js        everything else
assets/img/og.png        LinkedIn / social preview (1200×630)
serve.py                 local server with production headers
_headers, vercel.json    production security headers
```
