/**
 * Places where who controls the ground and who claims it are still in dispute.
 *
 * The border source draws control. That is a choice, not a verdict, and a
 * reader should be told so at the exact places where it matters. Boxes are only
 * used to decide when to show the sentence; nothing is drawn from them.
 */
interface Disputed { box: [number, number, number, number]; from: number; text: string }
const D: Disputed[] = [
  { box: [72.5, 32.3, 80.4, 37.1], from: 1947, text: "Jammu and Kashmir, including Ladakh, Gilgit-Baltistan and Aksai Chin, is claimed in whole or part by India, Pakistan and China." },
  { box: [91.6, 26.6, 97.4, 29.5], from: 1950, text: "Arunachal Pradesh is governed by India and claimed by China." },
  { box: [32.4, 44.3, 36.7, 46.2], from: 2014, text: "Russia annexed Crimea in 2014. The UN General Assembly regards it as part of Ukraine." },
  { box: [33.0, 46.0, 40.3, 50.2], from: 2014, text: "Parts of eastern and southern Ukraine are under Russian occupation. The front line has moved since this map was drawn." },
  { box: [34.2, 31.2, 35.6, 32.6], from: 1967, text: "The West Bank, East Jerusalem and Gaza have been occupied by Israel since 1967 and are claimed by Palestinians as their state." },
  { box: [35.6, 32.7, 35.95, 33.4], from: 1967, text: "Israel has held the Golan Heights since 1967. Most states regard it as Syrian." },
  { box: [119.9, 21.8, 122.1, 25.4], from: 1949, text: "Taiwan is governed by the Republic of China and claimed by the People's Republic of China." },
  { box: [20.0, 41.8, 21.8, 43.3], from: 2008, text: "Kosovo declared independence in 2008. Serbia and a number of other states do not recognise it." },
  { box: [32.2, 35.0, 34.7, 35.75], from: 1974, text: "Northern Cyprus is recognised only by Turkey." },
  { box: [-17.2, 20.7, -8.6, 27.7], from: 1975, text: "Western Sahara is mostly controlled by Morocco and claimed by the Sahrawi Republic." },
  { box: [40.0, 42.4, 44.9, 43.6], from: 1992, text: "Abkhazia and South Ossetia broke away from Georgia. Few states recognise them." },
  { box: [42.6, 8.0, 49.1, 11.5], from: 1991, text: "Somaliland declared independence in 1991 and is not widely recognised." },
];
export function disputedAt(lng: number, lat: number, year: number): string[] {
  return D.filter(({ box: [w, s, e, n], from }) => year >= from && lng >= w && lng <= e && lat >= s && lat <= n).map((d) => d.text);
}
