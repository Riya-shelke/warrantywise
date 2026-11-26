# 🛡️ WarrantyWise – Smart Product Warranty & Service Tracker

People forget warranty dates, lose purchase bills and miss service schedules. WarrantyWise keeps everything in one place.

## Features

**Core**
- Store product details and attach the purchase bill (image or small PDF)
- Track warranty expiry (base + extended warranty) with Active / Expiring soon / Expired status
- Service and maintenance reminders based on a service interval
- Repair and service history with costs
- Warranty claim tracking: Draft → Submitted → In Review → Approved / Rejected → Resolved (rejected claims can be appealed)
- Search, filter by status, and sort

**Unique features**
- 🩺 **Warranty Health Score** (0–100) per product and overall: warranty time left, service upkeep, saved bill
- ✅ **Claim Readiness Checklist**: tells you if the warranty is valid and whether you have the bill, serial number and store recorded
- 📅 **Calendar export (.ics)**: warranty-expiry and service reminders for Google Calendar / Outlook, with a 7-day alert
- 🔔 **Browser notifications** once a day for upcoming deadlines
- 💰 **Total cost of ownership**: purchase price plus repair spend
- 🔧 **One-click "Log routine service today"** that automatically resets the next service date
- 💾 **Backup and Restore** as a JSON file
- 📞 **Service center and support contacts** per product: service center (with Maps link), tap-to-call helpline, email, manual link, plus a **support contact log** (keep proof of every call or email)
- 📊 **Analytics charts**: warranty status split, health score per product, value by category, repair spend, and a 12-month warranty expiry timeline
- 🖨️ **Printable warranty report** (print or save as PDF)
- ⏰ **Reminder lead-time settings**: choose how many days before expiry or service you want to be warned
- 🏠 **Rooms and favorites**: group products by room, pin favorites to the top and dashboard
- 🌙 Redesigned interface with dark mode, sample data loader, fully responsive

## Tech

HTML, CSS and vanilla JavaScript (ES modules). Data is stored in the browser's `localStorage`, so there is no backend or database to set up. Business logic lives in `js/logic.js` as pure functions so it can be tested with Node's built-in test runner (no dependencies).

```
warrantywise/
├── index.html
├── css/styles.css
├── js/
│   ├── logic.js      # pure logic (dates, warranty, claims, health score, ICS, backup)
│   ├── storage.js    # localStorage wrapper
│   └── app.js        # UI and event handling
├── tests/logic.test.js     # 52 core test cases (TC01–TC52)
├── tests/features.test.js  # 36 new-feature test cases (FT01–FT36)
├── TESTING.md            # manual UI test checklist
├── package.json
└── vercel.json
```

## Run locally

```bash
npm start        # serves the app (uses npx serve), then open the URL it prints
npm test         # runs all 88 automated tests (Node 18+)
```

You can also just open the folder with the VS Code "Live Server" extension. ES modules need a server, so double-clicking `index.html` will not work.

## Deploy (GitHub + Vercel)

1. Create a new **empty** repository on GitHub named `warrantywise` (no README, no .gitignore).
2. In this folder run:
   ```bash
   git init
   git add .
   git commit -m "WarrantyWise: warranty and service tracker"
   git branch -M main
   git remote add origin https://github.com/<your-username>/warrantywise.git
   git push -u origin main
   ```
3. Go to vercel.com, sign in with GitHub, click **Add New → Project**, import `warrantywise`.
4. Leave **Framework Preset = Other**, build command and output directory empty, then click **Deploy**.
5. Open the `.vercel.app` URL and run through `TESTING.md`.

Every `git push` to `main` redeploys automatically.

## Test results

88 automated test cases:
- **TC01–TC52**: dates, warranty status, service reminders, validation, repairs, claims, health score, search/sort/summary, calendar export, backup/restore, XSS escaping, project structure.
- **FT01–FT36**: support contacts and safe links, reminder settings, rooms and favorites, analytics, printable report, and UI wiring checks.

The browser UI was also checked end to end in headless Chromium (31 checks: sample data, all views, filters, claims, contact log, forms and validation, persistence, XSS, dark mode, mobile width, no console errors). The manual version of this is in `TESTING.md`.

## Limitations

Data lives in one browser on one device (use Backup / Restore to move it). Bill images are compressed to fit browser storage (about 5 MB total).
