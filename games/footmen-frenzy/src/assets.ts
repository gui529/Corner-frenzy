const names = [
  "tile_grass", "tile_grass_flowers", "tile_grass_pebbles", "tile_forest", "tile_dirt", "tile_road", "tile_moss", "tile_cracked",
  "tile_cobble", "tile_stone", "tile_water_shallow", "tile_water", "tile_cliff", "tile_snow", "tile_bridge", "tile_mud",
  "tree_oak", "tree_pine", "tree_autumn", "tree_dead", "bush", "rocks", "rock_moss", "fence", "torch", "mine", "crate", "barrel",
  "hall_human", "hall_orc", "hall_undead", "shrine_elf", "vault", "shop",
  "unit_footman", "unit_rifle", "unit_grunt", "unit_ghoul", "unit_archer", "unit_knight", "unit_tauren", "unit_dryad",
  "hero_ember", "hero_shade", "hero_warden", "hero_bulwark",
];

export type Atlas = Record<string, HTMLImageElement>;

export function loadAtlas(onProgress: (n: number) => void): Promise<Atlas> {
  const atlas: Atlas = {};
  let done = 0;
  return Promise.all(
    names.map(
      (name) =>
        new Promise<void>((resolve, reject) => {
          const img = new Image();
          img.onload = () => {
            atlas[name] = img;
            done += 1;
            onProgress(done / names.length);
            resolve();
          };
          img.onerror = () => reject(new Error(`Missing sprite ${name}`));
          img.src = `${import.meta.env.BASE_URL}sprites/${name}.png`;
        }),
    ),
  ).then(() => atlas);
}
