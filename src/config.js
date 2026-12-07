export const PACKS = {
  p5:   { generations: 5,   stars: 20,  title: "5 генераций" },
  p10:  { generations: 10,  stars: 40,  title: "10 генераций" },
  p25:  { generations: 25,  stars: 100, title: "25 генераций" },
  p50:  { generations: 50,  stars: 175, title: "50 генераций — скидка" },
  p100: { generations: 100, stars: 300, title: "100 генераций — ВЫГОДНО!" }
};

export const GENERATION_COST = 1;

export function isAdmin(userId) {
  const ids = (process.env.ADMIN_IDS || "")
    .split(",").map(x => x.trim()).filter(Boolean);
  return ids.includes(String(userId));
}
