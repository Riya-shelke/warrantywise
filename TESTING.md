# Manual UI Test Checklist

Automated logic tests: run `npm test` (88 cases). Use this checklist for the browser UI, on `npm start` and again on the Vercel URL. Tick each item and note Pass / Fail.

| # | Test | Steps | Expected result |
|---|------|-------|-----------------|
| UI01 | Empty state | Open app with cleared storage | Dashboard shows "No products yet" with two buttons |
| UI02 | Load sample data | Click "Load sample data" | 4 products; stats show 2 active, 1 expiring, 1 expired |
| UI03 | Alerts | View dashboard after UI02 | Warning for fridge warranty and red alert for AC service overdue |
| UI04 | Add product | + Add Product, fill valid data, save | Product detail page opens with correct end date |
| UI05 | Required validation | Save with empty name | Error "Product name is required." |
| UI06 | Future date blocked | Enter tomorrow as purchase date | Error shown, product not saved |
| UI07 | Bill upload (image) | Attach a photo | Filename shown; preview on detail page |
| UI08 | Bill upload (invalid) | Attach a .txt file | Error "Please upload an image or a PDF." |
| UI09 | Edit product | Edit → change warranty months → save | End date and status update |
| UI10 | Search | Type a brand name | Grid filters instantly |
| UI11 | Filter and sort | Filter "Expired", sort by Name | Only expired shown, sorted A–Z |
| UI12 | Log service | Repairs tab → "Log routine service today" | Entry added; next service date moves forward |
| UI13 | Add repair | Add a Repair with cost | Appears in history; cost of ownership increases |
| UI14 | Delete repair | Click Delete on an entry | Entry removed |
| UI15 | Create claim | Claims tab → describe issue → Create | Claim shown as Draft |
| UI16 | Claim workflow | Click through Submitted → In Review → Approved → Resolved | Status steps recorded with dates; no buttons after Resolved |
| UI17 | Claim readiness | Open claims tab of a product with no bill | ❌ shown for missing bill |
| UI18 | Calendar export | Dashboard → Export reminders | `.ics` downloads and imports into a calendar |
| UI19 | Backup and restore | Backup, delete a product, Restore the file | Data returns |
| UI20 | Persistence | Reload the page | Data is still there |
| UI21 | Dark mode | Click 🌙 | Theme switches and persists after reload |
| UI22 | Delete product | Delete with confirmation | Product removed |
| UI23 | Mobile layout | Resize to phone width | No horizontal scrolling; nav wraps |
| UI24 | XSS safety | Name a product `<b>hi</b>` | Shown as plain text, not bold |
| UI25 | Analytics | Open Analytics with sample data | Status bar, health scores, category value and 12-month timeline all show |
| UI26 | Support tab | Open the refrigerator → Support tab | Service center, phone, manual link shown; Call button uses `tel:` |
| UI27 | Contact log | Add a note, then try an empty note | Note saved with date; empty note shows an error |
| UI28 | Bad contact data | Enter phone `abc` and link `javascript:alert(1)` when adding a product | Both rejected with error messages |
| UI29 | Rooms | Products → tick "Group by room"; filter by Bedroom | Products grouped under room headings; filter shows only that room |
| UI30 | Favorites | Click ☆ on a product; tick "Favorites" | Star turns gold; product pinned first and shown on the dashboard |
| UI31 | Settings | Settings → expiry warning 60, save | Dashboard label and statuses change; 0 is rejected |
| UI32 | Report | Open Report → Print | Table of all products; nav and buttons hidden in print preview |
