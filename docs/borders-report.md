# Border report

Written by `scripts/pipeline/report.py` after each run.

## Land with a state on it

Antarctica is left out. Blank land is land none of the three sources gives to a state that year.

| Year | Land covered | States |
|---|---|---|
| 3000 BC | 0% | 5 |
| 2000 BC | 1% | 5 |
| 1000 BC | 1% | 12 |
| 500 BC | 6% | 47 |
| 1 | 14% | 44 |
| 500 | 18% | 66 |
| 1000 | 25% | 139 |
| 1200 | 27% | 145 |
| 1300 | 32% | 174 |
| 1492 | 33% | 190 |
| 1600 | 37% | 136 |
| 1700 | 47% | 165 |
| 1800 | 59% | 181 |
| 1850 | 64% | 205 |
| 1885 | 78% | 164 |
| 1886 | 88% | 183 |
| 1900 | 98% | 182 |
| 1914 | 98% | 183 |
| 1950 | 100% | 186 |
| 2020 | 100% | 199 |

## Dates checked against Wikidata

- 548 start and end dates already agreed.
- 1022 were ten years apart or less, and were moved to Wikidata's year.
- 223 could not be checked: Wikidata gives no date, or several.
- 827 were further apart than that. They were left as the border source has them. The 40 widest gaps after 500 BC:

| State | | Border source | Wikidata |
|---|---|---|---|
| New Granada | starts | 1811 | 181 |
| Pandya Empire | starts | 1216 | 300 BC |
| Republic of San Marino | starts | 1797 | 301 |
| Georgia | starts | 567 | 1991 |
| Aquitaine | starts | 629 | 1960 |
| Goths | ends | 206 | 1475 |
| Cyprus Condominium | starts | 692 | 1960 |
| Morocco | starts | 1956 | 789 |
| Imamate of Oman | starts | 1913 | 751 |
| Aquitaine | ends | 895 | 2015 |
| Early Cheras | starts | 291 BC | 800 |
| Kingdom of Pamplona | ends | 865 | 1841 |
| Hungary | starts | 1947 | 1000 |
| Pandya Dynasty | starts | 592 | 300 BC |
| Kingdom of Germany | ends | 961 | 1806 |
| Kingdom of Khotan | starts | 888 | 56 |
| Eastern Roman Empire | ends | 632 | 1453 |
| Early Cheras | ends | 305 | 1102 |
| County of Rosellón | starts | 896 | 1659 |
| Pandya Dynasty | ends | 921 | 1650 |
| Russian Federation | starts | 1992 | 1263 |
| Duchy of Thuringia | ends | 723 | 1440 |
| Kingdom of Galicia | ends | 1125 | 1833 |
| Ghana Empire | starts | 793 | 100 |
| Mayan City-States | ends | 849 | 1521 |
| Romania | starts | 1990 | 1330 |
| Mauretania | ends | 42 | 698 |
| Principality of Waldeck and Pyrmont | starts | 1806 | 1180 |
| Grand Duchy of Kraków | ends | 1293 | 1918 |
| County of Rosellón | ends | 1176 | 1790 |
| Balinese Kingdom | starts | 1519 | 914 |
| Kingdom of León | ends | 1235 | 1833 |
| Kingdom of Castile | ends | 1235 | 1833 |
| Free City of Lübeck | starts | 1806 | 1226 |
| Grand Duchy of Kraków | starts | 1279 | 1846 |
| Early Balinese Kingdoms | ends | 1343 | 1908 |
| House of Savoy | starts | 1564 | 1003 |
| Kingdom of Aragon | ends | 1168 | 1707 |
| Norman England | ends | 1168 | 1707 |
| Anglo-Saxon England | ends | 533 | 1066 |

13 states ended when both Wikidata and OpenHistoricalMap say so, although Cliopatria drew them for longer:

- Shang Dynasty: ended 1046 BC, drawn until 1001 BC.
- Parthian Empire: ended 224, drawn until 237.
- Latin Empire: ended 1261, drawn until 1278.
- Nicaean Empire: ended 1261, drawn until 1278.
- Inca Empire: ended 1533, drawn until 1571.
- Songhai Empire: ended 1591, drawn until 1608.
- Ahmadnagar Sultanate: ended 1636, drawn until 1652.
- Brandenburg-Prussia: ended 1701, drawn until 1720.
- Regency of Algiers: ended 1830, drawn until 1845.
- Helvetic Republic: ended 1803, drawn until 1814.
- Septinsular Republic: ended 1807, drawn until 1819.
- Duchy of Mecklenburg: ended 1815, drawn until 1870.
- Grand Duchy of Berg: ended 1813, drawn until 1827.

## Names from 1886 on

CShapes uses one name for a country for all time. The name of the day comes from Cliopatria or OpenHistoricalMap, if its dates fit.
49 names were refused. For example:

- "Republic of Trinidad and Tobago" for Trinidad and Tobago from 1963: out of its dates.
- "Netherlands Antilles" for Surinam from 1886: out of its dates.
- "Hungarian Nationalists" for Hungary from 1956: out of its dates.
- "Kingdom of Yugoslavia" for Yugoslavia from 1919: out of its dates.
- "Serbia-Montenegro" for Yugoslavia from 1992: out of its dates.
- "Socialist Republic of Romania" for Rumania from 1948: out of its dates.
- "Federal Republic of Nigeria" for Nigeria from 1961: out of its dates.
- "Belgian Congo" for Congo, Democratic Republic of (Zaire) from 1890: out of its dates.
- "Denmark" for Iceland from 1886: it belongs to another country.
- "United States of America" for United States of America from 1946: one label for several countries.
- "British Colonial Empire" for Canada from 1911: one label for several countries.
- "British Colonial Empire" for Guyana from 1963: one label for several countries.
- "German Empire" for Germany (Prussia) from 1914: one label for several countries.
- "Austria-Hungary" for Austria-Hungary from 1916: one label for several countries.
- "Kingdom of Italy" for Italy/Sardinia from 1918: one label for several countries.
- "Union of Soviet Socialist Republics" for Russia (Soviet Union) from 1945: one label for several countries.
- "British Gold Coast" for Ghana from 1900: one label for several countries.

## OpenHistoricalMap shapes not used

- 85: one source, and no Wikidata id.
- 52: one outline for over 75 years, while Cliopatria shows the state growing or shrinking.
- 51: the outline does not close.
- 40: Wikidata calls it a people, a culture or a region, not a state.
- 34: one outline for over 300 years, and no second source.
- 28: one source, and Wikidata's dates disagree.
- 21: no outline.
- 460: drawn as one country's land, but Cliopatria shows that country did not hold most of it. These are claims, not control.
- 109 more were kept but trimmed to the part Cliopatria records as held.

Largest claims left out:

| Shape | Years | km² | Share Cliopatria confirms |
|---|---|---|---|
| Viceroyalty of Peru | 1574 to 1584 | 14,788,162 | 21% |
| Dominion of Canada | 1880 to 1885 | 10,370,503 | 32% |
| Viceroyalty of New Spain | 1786 to 1794 | 8,099,411 | 39% |
| Colony of New South Wales | 1825 to 1835 | 5,253,151 | 2% |
| Mexican Empire | 1821 to 1821 | 4,278,596 | 46% |
| Rupert's Land | 1670 to 1762 | 4,256,706 | 2% |
| Brazil State | 1709 to 1774 | 4,252,769 | 49% |
| French Louisiana | 1717 to 1761 | 3,963,200 | 2% |
| State of Maranhão | 1709 to 1750 | 3,508,040 | 13% |
| State of Grão-Pará and Maranhão | 1751 to 1771 | 3,508,040 | 44% |
| Viceroyalty of New Granada | 1739 to 1776 | 3,067,509 | 61% |
| North-West Territories | 1670 to 1869 | 2,982,254 | 0% |
| Captaincies of Brazil | 1534 to 1548 | 2,834,960 | 4% |
| Governorate General of Brazil | 1549 to 1620 | 2,834,960 | 14% |
| Later Jin | 1618 to 1635 | 2,826,720 | 34% |
| French West Africa | 1902 to 1885 | 2,671,277 | 51% |
| Swan River Colony | 1829 to 1831 | 2,609,805 | 0% |
| Colony of Western Australia | 1832 to 1885 | 2,609,805 | 2% |
| Denmark | 1814 to 1814 | 2,561,569 | 11% |
| Colony of Louisiana | 1801 to 1802 | 2,490,040 | 1% |
| Congo Free State | 1885 to 1885 | 2,340,624 | 2% |
| Colony of Canada | 1673 to 1712 | 2,286,816 | 12% |
| Province of Quebec | 1774 to 1782 | 2,154,728 | 8% |
| Turco-Egyptian Sudan | 1820 to 1866 | 2,063,826 | 54% |
| Russian America | 1799 to 1866 | 1,729,973 | 35% |

## The old list of hand corrections

`facts/border-fixes.json` held 149 corrections. The new map was asked the same question for each one.
98 are now right without it. 51 differ:

| Old entry | Years | What the new map says | Old reason |
|---|---|---|---|
| Czechoslovakia | 1945 to 1946 | Czechoslovak Republic | Drawn as the USSR. Czechoslovakia was restored in 1945. |
| Czechoslovakia | 1969 to 1992 | Czechoslovak Socialist Republic; Czech and Slovak Federative Republic | Drawn as the USSR after the 1968 invasion. Czechoslovakia existed until 31 December 1992. |
| Hungary | 1945 to 1946 | Hungarian Republic | Drawn as the USSR while occupied. |
| Aztec Triple Alliance | 1440 to 1449 | Nonohualca (part of Aztec Triple Alliance) | Left blank between two dates when it plainly existed. |
| Kuomintang | 1924 to 1927 | China | Left blank. The Beijing government was still the recognised state. |
| United States of America | 1804 to 1810 | Spanish Empire | New Orleans is left blank after the Louisiana Purchase. |
| French Cochinchina | 1856 to 1859 | Nguyễn Dynasty; New Caledonia | Saigon is labelled New Caledonia in 1859. |
| Somali Democratic Republic | 1970 to 1991 | Somali Democratic Republic; Federal Republic of Somalia; Somalia | The present name dates from 2012. |
| Allied-occupied Berlin | 1945 to 1948 | United States of America | The dataset draws the four sectors of Berlin as the occupying countries themselves, and has the French and American sectors the wrong way round. |
| West Berlin | 1949 to 1990 | German Democratic Republic; Federal Republic of Germany | The dataset draws the four sectors of Berlin as the occupying countries themselves, and has the French and American sectors the wrong way round. |
| Allied-occupied Berlin | 1945 to 1948 | United States of America | The dataset draws the four sectors of Berlin as the occupying countries themselves, and has the French and American sectors the wrong way round. |
| West Berlin | 1949 to 1990 | German Democratic Republic; Federal Republic of Germany | The dataset draws the four sectors of Berlin as the occupying countries themselves, and has the French and American sectors the wrong way round. |
| Allied-occupied Berlin | 1945 to 1948 | French Fourth Republic | The dataset draws the four sectors of Berlin as the occupying countries themselves, and has the French and American sectors the wrong way round. |
| West Berlin | 1949 to 1990 | German Democratic Republic; Federal Republic of Germany | The dataset draws the four sectors of Berlin as the occupying countries themselves, and has the French and American sectors the wrong way round. |
| West Berlin | 1949 to 1990 | German Democratic Republic; Federal Republic of Germany | The dataset draws the four sectors of Berlin as the occupying countries themselves, and has the French and American sectors the wrong way round. |
| German Democratic Republic | 1949 to 1990 | German Democratic Republic; Federal Republic of Germany | East Berlin was the capital of East Germany. |
| New Caledonia | 1860 to 1955 | French Indochina (part of Second French Empire); New Caledonia and Dependencies (part of French Third Republic) | New Caledonia is labelled French Indochina. |
| Kerguelen Islands | 1895 to 1955 | French Indochina (part of French Third Republic); French Fourth Republic | The Kerguelen Islands are labelled French Indochina. |
| Dutch Guiana | 1803 to 1804 | Berbice | Guiana is labelled Dutch East Indies. |
| Macedonian Empire | -331 to -324 | Ptolemaic Kingdom | Alexander the Great was alive; Ptolemy ruled Egypt only after him. |
| Ayyubid Sultanate | 1241 to 1249 | Abbasid Caliphate | The Mamluks took power in Egypt in 1250. |
| Carolingian Empire | 882 to 886 | West Franks (part of Carolingian Empire) | Charles the Fat ruled the whole empire; Germany was not part of West Francia. |
| Allied-occupied Constantinople | 1919 to 1923 | Ottoman Empire; State of Turkey | A joint Allied occupation of Ottoman ground, not British land. |
| Habsburg Monarchy | 1529 to 1555 | Kingdom of Spain (part of Spanish Empire) | Austria and Bohemia were ruled by Ferdinand of Habsburg, not from Spain. |
| Northern Yuan | 1369 to 1374 | Ming Dynasty | The Yuan court left Beijing in 1368. |
| Austrian Empire | 1850 to 1852 | Hungarian Nationalists | The revolution was defeated in 1849. |
| Batavian Republic | 1795 to 1806 | British Cape Colony (part of British Empire) | Garbled name. |
| Iraqi Republic | 1959 to 1959 | Iraq | The federation lasted from February to August 1958. |
| Macedonian Empire | -330 to -327 | nobody | Alexander took Babylon in 331 BCE and Darius III died in 330 BCE. |
| British Africa | 1961 to 1972 | Federation of Rhodesia and Nyasaland (part of British Empire); Rhodesia | The protectorate became Kenya Colony in 1920. |
| Lao People's Democratic Republic | 1976 to 2024 | Laos | The usual name is different. |
| Khmer Republic | 1971 to 1974 | Cambodia | The monarchy was abolished in October 1970. |
| Democratic Kampuchea | 1975 to 1975 | Cambodia | The Khmer Rouge took Phnom Penh in April 1975. |
| Democratic Kampuchea | 1976 to 1978 | Cambodia | The party name is used for the state. |
| Jammu and Kashmir | 1846 to 1947 | Kashmir and Jammu; British Raj (part of British Empire); Jammu and Kashmir (part of Dominion of India) | Words reversed. |
| Third Hellenic Republic | 1975 to 1975 | Greece | The junta fell in July 1974. |
| Gaza Strip | 2014 to 2024 | State of Israel | The name of the place is clearer than the party. |
| Portuguese Republic | 1926 to 1932 | Portuguese Angola (part of Kingdom of Portugal) | The Estado Novo dates from 1933. |
| Dominion of Canada | 1867 to 1870 | nobody | A Dominion from 1 July 1867. Self-governing, but drawn as part of a colonial lump. |
| Canada | 1871 to 1931 | nobody; Dominion of Canada; Canada | A Dominion from 1867; British Columbia joined in 1871. Self-governing, but drawn as part of a colonial lump. |
| Khedivate of Egypt | 1885 to 1913 | British Africa (part of British Empire); Egypt (part of British Empire) | British-occupied from 1882, but the Khedivate went on until 1914. |
| Yuan Dynasty | 1271 to 1293 | Mongol Empire | Kublai proclaimed the dynasty in 1271. |
| Ilkhanate | 1256 to 1293 | Mongol Empire | Hulegu ruled Persia as his own khanate from 1256. |
| Golden Horde | 1260 to 1293 | Mongol Empire | Effectively separate after the empire divided in 1260. |
| Chagatai Khanate | 1260 to 1293 | Mongol Empire | Effectively separate after the empire divided in 1260. |
| Habsburg Monarchy | 1529 to 1533 | Kingdom of Spain (part of Spanish Empire) | Vienna is drawn as Ottoman. The siege of 1529 failed. |
| Habsburg Monarchy | 1683 to 1686 | Kingdom of Hungary | Vienna is drawn as Ottoman. The siege of 1683 failed. |
| British West Africa | 1796 to 1884 | the old entry no longer matches the source | West African settlements are labelled Cape Colony. |
| British Seychelles | 1811 to 1884 | British Cape Colony (part of British Empire) | The Seychelles are labelled Cape Colony. |
| Commonwealth of Australia | 1901 to 1931 | Commonwealth of Australia | Canada and New Zealand are counted in the empire until the Statute of Westminster in 1931, but Australia is not. |
| Mandatory Iraq | 1920 to 1931 | the old entry no longer matches the source | A British mandate. |
