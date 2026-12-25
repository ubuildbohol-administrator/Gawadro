# Gawadro

Gawadro (from the Filipino *gawad*, award, and *kuwadro*, picture frame) makes seminar certificates and evaluation reports in the browser. Add names or check who qualifies, choose a design, review the flagged records, and download the files. There is no account, server, or database.

**Status:** all three phases are built: certificates; who qualifies and the evaluation report; and roles, certificate numbers, signatures, two per page, and offline use.

## Run, test, build

You need Node 22 or newer.

```sh
npm install
npm run dev        # development server
npm test           # unit tests
npm run test:e2e   # builds, then tests the production build in a real browser (port 4319)
npm run build      # type-checks and writes the site to dist/
```

The browser tests use Microsoft Edge on Windows. On other systems, run `npx playwright install chromium` once first.

## Deploy

Live at <https://gawadro.vercel.app>. To publish a new version, sign in once with `npx vercel login`, then run `npm run deploy`. It builds here and uploads only the finished app, not the source. `vercel.output.json` holds the response headers.

For any other host, upload the contents of `dist/` to any static host. It works from a subfolder and needs no server settings. It must be served over HTTP or HTTPS: opening `index.html` from disk does not work.

## Privacy

- A Content Security Policy in the built page sets `connect-src 'none'`. The browser itself blocks fetch, XHR, WebSocket, and beacon requests, including to the site's own host. The certificate fonts are inside the script files for this reason. The interface font (Archivo) is one file served by the site itself, and `font-src 'self'` blocks fonts from anywhere else.
- Workers start from blobs, so they follow the same policy on any host.
- Nothing is written to localStorage, sessionStorage, or IndexedDB. Closing the tab clears everything. The browser cache holds only the app's own files, for offline use.
- Your web host still sees ordinary page visits, such as IP addresses.
- The development server does not apply the policy. Use a production build with real data.
- **Project files contain names, emails, and evaluation answers in readable form.** Treat them as personal data.
- From registration and attendance files, only the name and email columns are kept. Evaluation files keep every column, because any of them can be a question.

## How names are cleaned

The original text is always kept, and every change can be edited or undone.

- Extra spaces and invisible characters are removed.
- Names in ALL CAPS or all lowercase get normal capitals. Mixed-case names keep their spelling, except for words in full capitals ("Juan DELA CRUZ").
- "de", "del", "dela", "delas", "delos", "de la", and "de los" become lowercase after the first word. A family that writes "Dela Cruz" needs a manual edit when the source was in capitals.
- "Last, First" order, garbled letters, missing names, and duplicates are flagged and never changed automatically.
- Rows with data but no name are kept and must be filled in or unticked. Fully blank rows are skipped and their row numbers are shown.

- "Pedro Jr. Santos" becomes "Pedro Santos Jr.", which happens when the suffix is typed in the first-name column.

## How people are matched

| Case | Result |
|---|---|
| Same email, compatible name, one candidate | Matched automatically |
| Same email, different names, or Jr. against Sr. | Review |
| Same email, but only one record has a suffix | Review |
| Same email, but one record has no name | Review |
| Same name, different or missing email | Review |
| Several candidates | Review |
| Similar name only | Suggestion. Does not block export |
| No candidate | Listed under "No match" |

**Compatible names** have the same first name and the same surname after ignoring case, accents, punctuation, "Ma."/"Maria", and "Last, First" order. A middle name may be missing or shortened to an initial, but may not contradict: "Juan P. Cruz" fits "Juan Perez Cruz" and "Juan Cruz", not "Juan Santos Cruz". Surname particles belong to the surname, so "Cruz" does not fit "dela Cruz". Different suffixes never fit.

- Repeated attendance rows with the same email and a compatible name become one person. You can split them.
- A registration record is used for one person only.
- Every row in the attendance file counts as attended. Remove rows marked absent before importing.
- Open review records block all certificate exports until you decide or exclude them, even evaluation records when the rule is attendance only.
- Values such as "n/a" in the email column count as no email.

## How the report is calculated

- Mean = sum of (rating x count) / valid answers, in whole-number arithmetic, rounded half up to 2 decimals, then looked up in the ranges.
- "Mean of question means" averages the unrounded question means, one figure per scale. Averaging the printed means by hand can differ by 0.01.
- Ratings are whole scale points. Blanks are left out. Anything else, such as 4.5 or 9 on a 1 to 5 scale, is flagged and left out.
- One evaluation counts per person: the latest by submission time. When day and month order cannot be known, or a time is missing, the last row counts. You can pick another.
- When an attendance file is loaded, only evaluations matched to an attendee count, unless you tick the option to include the others. The report states how many were left out and why.
- Comments are sorted alphabetically, so their order does not point to a respondent.

## Roles, numbers, signatures, and printing

- **Roles:** participant, speaker, organizer, winner. Pick a role when importing names, or per person in the list. Each text box can have its own wording per role. A role without its own wording uses the participant wording, and the export page warns when a role has none at all.
- **Certificate numbers** are given out with a button on the export page, in list order. A person then keeps their number. Excluding or removing people never renumbers the others, and their numbers are not reused. Numbers live in the project file, so save it after exporting. Without it, a later session starts again from 1.
- **Signatures** print under the text and over the background, and are the same for every role. A signature image is stored in the project file, so keep that file private.
- **Two per page** always uses A4 paper. Landscape designs are stacked, portrait designs go side by side. Letter designs are scaled to fit, with a small margin. No cut line is printed.

## Offline use

After the first visit, the header says "Ready to use offline" and the app opens without a connection. This needs HTTPS (or localhost).

- `sw.js` stores the app's own files in the browser cache. It never stores attendee data. The page itself still cannot make network requests; only `sw.js` can, to download the app's files.
- **After you deploy a new version, an update icon appears beside Open and Save.** A pop-up confirms when the update is done. It warns about unsaved work, and asks to close other tabs of the app first. Closing every tab and opening the app again also works. A plain refresh does not.

## Designing a certificate

- **Ready-made:** 16 certificates with the wording, fields, signature lines and picture placeholders already in place. Pick one, then fill in the details on the Fields tab. It replaces what is on the certificate but keeps your event title, date, field values, filled pictures and edited signers. Undo brings the old one back.
- **Style only:** 32 original designs, sorted into Seminars, Sports, School, Tech, Culture and Formal. A design can be in more than one category. Click one, or drag it onto the certificate. It sets the background, fonts, colors and layout. Your words, pictures and added items stay. Undo brings the old look back.
- **Elements:** text, a paragraph that wraps, a date and place line, a signature line, a certificate number, pictures, and 39 seals, ornaments, frames, shapes and symbols. Click to add, or drag to the exact spot. Picture files can also be dropped straight from a folder onto the certificate.
- **Logos:** each logo you add joins a row at the top, spaced evenly over the main text. Drag one out of the row and it stays where you put it.
- **Fields:** a word in braces, such as `{Venue}`, is filled in when printing. `{Name}`, `{Event}`, `{Date}`, `{Role}` and `{Number}` are built in, and you can make your own. A field you make has one value for everyone, and any person can have their own: type it in the names table, or keep that column when importing a spreadsheet. A person's own value wins. Braces that match no field print as typed. The export page lists those, and everyone who has a field left blank.
- **Layers:** everything on the certificate, front to back. Drag to reorder, double-click to rename, lock to stop changes by mouse and keyboard on the certificate, or hide. Hidden layers do not print. Opacity is under Edit.
- **Picture placeholders** hold a place for a logo or signature. Double-click one, or drop a picture on it. An empty one never prints, and the export page says so.
- **Title and name:** some templates print the title in capitals with a big first word, and put a line under the name. Turn either on or off under Edit.
- **From Canva:** in Canva, clear the name, title and other text that this app prints. Choose Share, Download, then PDF Print (one page) or PNG. Upload it under Templates. It becomes the background and stays on your device. No Canva artwork ships with this app: Canva's license does not allow its content in a product that lets other people reuse it. If you deploy the app for others, keep it that way.
- **On the certificate:** drag to move, drag a round handle to resize, double-click to edit the words. Guides appear when edges, middles or text baselines line up with the page or another item. Arrow keys nudge, Delete removes. The name, event title and date cannot be removed, but they can be hidden.
- **Right-click** anything on the certificate or in Layers to cut, copy, duplicate, delete, lock or hide it, or to choose its layer. Pictures copied in other programs need Ctrl+V.
- **Shortcuts:** Ctrl+Z undo, Ctrl+Y or Ctrl+Shift+Z redo, Ctrl+C, X and V copy, cut and paste (pictures copied in other programs too), Ctrl+D duplicate, Ctrl+] and Ctrl+[ bring forward and send backward, Ctrl+S save. While dragging: Shift keeps to one direction, Alt turns off the guides, Esc cancels. On a Mac, use Cmd.
- On a touch screen, tap to add, then drag on the certificate.

To add a ready-made certificate, add it to `EXAMPLES` in `src/pdf/examples.ts`. To add a style, add its name to `TEMPLATE_IDS` in `src/core/design.ts` and its categories, colors, fonts and artwork to `TEMPLATES` in `src/pdf/templates.ts`. The tests cover it automatically.

## Limits

- Spreadsheets up to 20 MB, backgrounds up to 25 MB. Old `.xls` files must be saved as `.xlsx`.
- Separate PDFs are refused above about 1.5 GB in total, because each one holds its own copy of the background. Use the combined PDF or a smaller image.
- The fonts cover Latin, Greek, and Cyrillic to varying degrees. Characters a font cannot print are flagged before export.
- PDF backgrounds must have one page, no password, and no stored rotation. Form fields and annotations in them are not printed.

## Code layout

```
src/core/    pure logic: names, matching, eligibility, report figures, layout, project file
src/pdf/     templates, fonts, PDF and ZIP building
src/worker/  file reading, Word and Excel output, and export in a Web Worker
src/ui/      Preact screens, shared pieces (parts.tsx), and all styling (style.css, light and dark)
tests/       unit tests; tests/e2e runs against the production build
```

Project files saved by every earlier version (schema 1 to 6) still open.

The preview and the PDF use the same layout function (`layoutText`), so what you see is what prints.
