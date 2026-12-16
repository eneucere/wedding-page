// ============================================================
//  EDIT ME: Pet table names + photo filenames
//  Photo for each table goes in pets/<slug>.jpg
//  e.g. pets/jeremy.jpg, pets/queen-betts.jpg
//  JPG, PNG, or WEBP all work if you change "file" below.
// ============================================================

window.SEATING_DATA = {
  // 8 rows x 3 columns, left to right (updated layout).
  petTables: [
    { pet: "Jeremy",        file: "pets_small/jeremy.jpg" },
    { pet: "Rachel",        file: "pets_small/rachel.jpg" },
    { pet: "Rebecca",       file: "pets_small/rebecca.jpg" },

    { pet: "Jason",         file: "pets_small/jason.jpg" },
    { pet: "Bandit",        file: "pets_small/bandit.jpg" },
    { pet: "Bart",          file: "pets_small/bart.jpg" },

    { pet: "Jenny",         file: "pets_small/jenny.jpg" },
    { pet: "Queen Betts",   file: "pets_small/queen-betts.jpg" },
    { pet: "Mai",           file: "pets_small/mai.jpg" },

    { pet: "Chungy",        file: "pets_small/chungy.jpg" },
    { pet: "Rambo",         file: "pets_small/rambo.jpg" },
    { pet: "Bow",           file: "pets_small/bow.jpg" },

    { pet: "Carlton Banks", file: "pets_small/carlton-banks.jpg" },
    { pet: "Carrot",        file: "pets_small/carrot.jpg" },
    { pet: "Gizmo",         file: "pets_small/gizmo.jpg" },

    { pet: "Bowtie",        file: "pets_small/bowtie.jpg" },
    { pet: "Aki",           file: "pets_small/aki.jpg" },
    { pet: "Mouse",         file: "pets_small/mouse.jpg" },

    { pet: "Pizza",         file: "pets_small/pizza.jpg" },
    { pet: "Charlotte",     file: "pets_small/charlotte.jpg" },
    { pet: "Fobe",          file: "pets_small/fobe.jpg" },

    { pet: "Benito",        file: "pets_small/benito.jpg" },
    { pet: "Meli",          file: "pets_small/meli.jpg" },
  ],

  // Fallback guests if guests.csv is missing/empty.
  // Format: { guest: "Jane Smith", table: "Jeremy" }
  // "table" must match a pet name above.
  guests: [
    // Example only — will be replaced by guests.csv when that file has rows.
    // { guest: "Jane Smith", table: "Jeremy" },
  ],
};
