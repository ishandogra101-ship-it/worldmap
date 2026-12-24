// The states and peoples of the two trial years, straight from the published map files.
import fs from "node:fs"; import { feature } from "topojson-client";
const D = "public/data/", read = (f) => JSON.parse(fs.readFileSync(D + f)), out = process.argv[2];
for (const y of [1492, 1969]) {
  const row = read("borders/manifest.json").filter((r) => r.year <= y).at(-1), [file, at] = row.file.split("#"), t = read(file);
  const states = feature(t, t.objects.b).features.filter((f) => f.properties.FROM <= +at && +at <= f.properties.TO);
  const part = read("peoples/index.json").find((p) => p.from <= y && y <= p.to), pt = part && read(part.file);
  const peoples = pt ? feature(pt, pt.objects.p).features.filter((f) => f.properties.FROM <= y && y <= f.properties.TO) : [];
  fs.writeFileSync(`${out}/${y}.json`, JSON.stringify({ states, peoples }));
  const people = read("people.json").filter((e) => e.portrait && e.startYear <= y - 8 && e.endYear >= y).sort((a, b) => b.prominence - a.prominence);
  fs.writeFileSync(`${out}/${y}-people.json`, JSON.stringify(people));
  console.log(y, states.length, peoples.length, people.length);
}
