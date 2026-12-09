export const destinations = [
  { name: "Petronas Twin Towers", lng: 101.71173, lat: 3.15786 },
  { name: "Pavilion Kuala Lumpur", lng: 101.71307, lat: 3.1489 },
  { name: "Merdeka Square", lng: 101.69361, lat: 3.14896 },
  { name: "KL Sentral", lng: 101.68672, lat: 3.13405 },
];
export const tidy = (s) =>
  (s || "")
    .split(" - ")[0]
    .trim()
    .replace(/Klcc/i, "KLCC")
    .replace(/Pwtc/i, "PWTC")
    .replace(/\b(Kl|Pj|Sj|Mrt|Lrt|Brt|Usj)(?=\d|\b)/gi, (match) =>
      match.toUpperCase(),
    );
export const districtLabels = [
  ["KAMPUNG BARU", 101.7076, 3.1672],
  ["CHOW KIT", 101.69587, 3.1633],
  ["BUKIT NANAS", 101.70322, 3.15153],
  ["DANG WANGI", 101.6992, 3.15898],
  ["CITY CENTRE", 101.71594, 3.15304],
  ["BUKIT BINTANG", 101.7116, 3.1454],
  ["IMBI", 101.71518, 3.1404],
  ["PUDU", 101.71399, 3.13392],
  ["AMPANG PARK", 101.7216, 3.16374],
  ["BRICKFIELDS", 101.6855, 3.129],
  ["CHINATOWN", 101.6966, 3.1436],
  ["TITIWANGSA", 101.7031, 3.1772],
  ["DATO’ KERAMAT", 101.73313, 3.171],
  ["LAKE GARDENS", 101.6837, 3.1459],
  ["KAMPUNG PANDAN", 101.7365, 3.144],
  ["SENTUL", 101.692, 3.184],
  ["BANGSAR", 101.668, 3.13],
];
export const landmarks = [
  ["KLCC Park", 101.71527, 3.15637, "park"],
  ["KL Forest Eco Park", 101.70223, 3.14893, "park"],
  ["Taman Tasik Titiwangsa", 101.7068, 3.17838, "park"],
  ["KL Tower", 101.7039, 3.15341, "poi"],
  ["Merdeka Square", 101.6936, 3.14896, "poi"],
  ["Pavilion KL", 101.71305, 3.14888, "poi"],
  ["Perdana Botanical Garden", 101.6843, 3.1465, "park"],
  ["Royal Selangor Golf Club", 101.7254, 3.1466, "park"],
  ["TRX City Park", 101.7191, 3.1424, "park"],
];
// Illustrative sheltered pieces along the KLCC–Bukit Bintang corridor.
export const shelter = [
  [
    [101.71168, 3.15776],
    [101.7123, 3.15741],
    [101.71272, 3.15671],
    [101.71299, 3.15634],
  ],
  [
    [101.71299, 3.15634],
    [101.71224, 3.15591],
    [101.71256, 3.15513],
    [101.71339, 3.15422],
    [101.71364, 3.15393],
  ],
  [
    [101.71364, 3.15393],
    [101.71316, 3.15365],
    [101.71241, 3.15315],
    [101.71217, 3.15277],
    [101.71168, 3.15241],
    [101.71127, 3.15202],
    [101.71091, 3.15143],
    [101.71183, 3.15025],
    [101.71255, 3.14958],
  ],
];
