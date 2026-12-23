/**
 * Cuts a Wikidata record down to what the rules need, and decides nothing.
 * A statement becomes [value, rank, has a real source, qualifiers].
 */
const KEEP = ["P31", "P279", "P569", "P570", "P1317", "P19", "P20", "P39", "P571", "P576", "P580", "P582", "P585", "P619", "P575", "P189", "P276", "P625",
  "P17", "P36", "P1001", "P361", "P131", "P155", "P156", "P1365", "P1366", "P1906", "P1313", "P1427", "P2046", "P460"];
const QUALS = ["P580", "P582", "P585", "P1001", "P642", "P17", "P1319", "P1326", "P1480", "P448", "P1365", "P276"];

function value(snak) {
  if (snak?.snaktype === "somevalue") return "?";           // it exists, nobody knows what it is
  if (snak?.snaktype !== "value") return "-";                // there is none
  const v = snak.datavalue.value;
  if (typeof v !== "object") return v;
  if (v.id) return v.id;
  if (v.time) return [v.time.replace(/T.*/, ""), v.precision];
  if (v.latitude !== undefined) return /\/Q2$/.test(v.globe ?? "") ? [v.longitude, v.latitude] : "off earth";
  if (v.amount) return [Number(v.amount), (v.unit ?? "").replace(/^.*\//, "")];
  return "?";
}
/** A reference that names something other than "a Wikipedia said so". */
const sourced = (s) => (s.references ?? []).some((r) => Object.keys(r.snaks ?? {}).some((p) => !["P143", "P4656", "P813", "P887", "P3452"].includes(p)));

export function slim(e) {
  const c = {};
  for (const p of KEEP) {
    const list = (e.claims?.[p] ?? []).filter((s) => s.rank !== "deprecated").map((s) => {
      const q = Object.fromEntries(QUALS.filter((k) => s.qualifiers?.[k]).map((k) => [k, s.qualifiers[k].map(value)]));
      const out = [value(s.mainsnak), s.rank === "preferred" ? 1 : 0, sourced(s) ? 1 : 0];
      if (Object.keys(q).length) out.push(q);
      return out;
    });
    if (list.length) c[p] = list;
  }
  const wikis = Object.keys(e.sitelinks ?? {}).filter((k) => /^[a-z_]+wiki$/.test(k) && !/^(commons|species|wikidata|meta|sources|outreach|foundation|mediawiki)wiki$/.test(k));
  return { q: e.id, n: e.labels?.en?.value ?? e.labels?.mul?.value, d: e.descriptions?.en?.value, w: e.sitelinks?.enwiki?.title, f: wikis.length, c };
}
