// Copies the daily data files into the website build, so the app can load them
// from the same fast site, and makes archive.json: the list of past debriefs.
const fs = require("fs");
const path = require("path");

const from = path.join(__dirname, "..", "..", "data");
const to = path.join(__dirname, "..", "dist", "data");
fs.mkdirSync(to, { recursive: true });

const archive = [];
for (const name of fs.readdirSync(from)) {
  if (!name.endsWith(".json")) continue;
  fs.copyFileSync(path.join(from, name), path.join(to, name));
  const m = name.match(/^debrief_(\d{4}-\d{2}-\d{2})\.json$/);
  if (m) {
    try {
      const d = JSON.parse(fs.readFileSync(path.join(from, name), "utf8"));
      archive.push({ date: m[1], headline: String(d.headline || "").replace(/\[\[|\]\]/g, ""), mood: d.mood || "mixed" });
    } catch {
      // skip a broken file
    }
  }
}
archive.sort((a, b) => (a.date < b.date ? 1 : -1));
fs.writeFileSync(path.join(to, "archive.json"), JSON.stringify(archive));
console.log(`Copied data and listed ${archive.length} past debriefs`);
