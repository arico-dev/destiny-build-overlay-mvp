// Datos de ejemplo para el MVP.
// En una versión real: actividades/modificadores vendrían del manifiesto de Bungie
// y el inventario del jugador vía Bungie API (OAuth).
// Los nombres usan textos oficiales del manifiesto (ES/EN) cuando aplica.

const ACTIVITIES = [
  {
    id: "gm_nightfall",
    name: { es: "Ocaso Gran Maestro", en: "Grandmaster Nightfall" },
    variants: [
      { es: "Corriente de la hiperred", en: "HyperNet Current" },
      { es: "La espada de Luz", en: "The Lightblade" },
      { es: "Lago de sombras", en: "Lake of Shadows" },
      { es: "Cuna de los viles", en: "Birthplace of the Vile" },
      { es: "El contrabandista de armas", en: "The Arms Dealer" },
      { es: "Guarida de los Demonios", en: "The Devil's Lair" },
      { es: "Galería Sextante", en: "The Glassway" },
      { es: "Campo de demostración", en: "Proving Grounds" },
      { es: "Celador de nada", en: "Warden of Nothing" },
      { es: "La corrupta", en: "The Corrupted" },
      { es: "S.A.B.E.R. caído", en: "Fallen S.A.B.E.R." },
      { es: "Siniestro del Éxodo", en: "Exodus Crash" },
      { es: "Espira Invertida", en: "The Inverted Spire" },
      { es: "La terminal de perspicacia", en: "The Insight Terminus" },
      { es: "El Cubil Hueco", en: "The Hollowed Lair" },
      { es: "El Bastión Escarlata", en: "The Scarlet Keep" },
      { es: "La deshonra", en: "The Disgraced" }
    ],
    defaultModifiers: ["overload", "barrier", "unstoppable", "surges_arc", "threat_solar", "limited_revives"],
    tags: ["endgame", "pve", "champions", "match_game", "survivability"]
  },
  {
    id: "raid",
    name: { es: "Incursión (raid)", en: "Raid" },
    variants: [
      { es: "El filo de la salvación", en: "Salvation's Edge" },
      { es: "Raíz de las pesadillas", en: "Root of Nightmares" },
      { es: "Juramento del discípulo", en: "Vow of the Disciple" },
      { es: "Cámara de Cristal", en: "Vault of Glass" },
      { es: "Cripta de la Piedra Profunda", en: "Deep Stone Crypt" },
      { es: "Jardín de la Salvación", en: "Garden of Salvation" },
      { es: "Último deseo", en: "Last Wish" },
      { es: "El fin de Crota", en: "Crota's End" },
      { es: "Caída del Rey", en: "King's Fall" }
    ],
    defaultModifiers: ["surges_strand", "overload", "unstoppable"],
    tags: ["endgame", "pve", "dps", "team"]
  },
  {
    id: "dungeon",
    name: { es: "Mazmorra", en: "Dungeon" },
    variants: [
      { es: "Huésped vespertino", en: "Vesper's Host" },
      { es: "Doctrina desgarrada", en: "Sundered Doctrine" },
      { es: "Espectros de las Profundidades", en: "Ghosts of the Deep" },
      { es: "Espira de la vigía", en: "Spire of the Watcher" },
      { es: "Dualidad", en: "Duality" },
      { es: "Garras de la avaricia", en: "Grasp of Avarice" },
      { es: "Profecía", en: "Prophecy" },
      { es: "Foso de la Herejía", en: "Pit of Heresy" },
      { es: "El trono despedazado", en: "The Shattered Throne" },
      { es: "Ruina de la guerrera", en: "Warlord's Ruin" }
    ],
    defaultModifiers: ["barrier", "unstoppable", "surges_void"],
    tags: ["endgame", "pve", "solo_friendly"]
  },
  {
    id: "legend_campaign",
    name: { es: "Actividad legendaria / campaña", en: "Legendary activity / campaign" },
    variants: [
      { es: "Misión legendaria", en: "Legendary mission" },
      { es: "Acometida: Lista de juego", en: "Onslaught: Playlist" }
    ],
    defaultModifiers: ["surges_solar", "threat_arc"],
    tags: ["pve", "density", "survivability"]
  },
  {
    id: "vanguard_ops",
    name: { es: "Operaciones de la Vanguardia", en: "Vanguard Ops" },
    variants: [
      { es: "Lista de juego", en: "Playlist" }
    ],
    defaultModifiers: ["surges_arc"],
    tags: ["pve", "casual", "adclear"]
  },
  {
    id: "crucible",
    name: { es: "Crisol (PvP)", en: "Crucible (PvP)" },
    variants: [
      { es: "Control", en: "Control" },
      { es: "Supremacía", en: "Supremacy" },
      { es: "Pruebas de Osiris", en: "Trials of Osiris" },
      { es: "Competitivo", en: "Competitive" }
    ],
    defaultModifiers: [],
    tags: ["pvp", "duel", "neutral"]
  },
  {
    id: "gambit",
    name: { es: "Gambito", en: "Gambit" },
    variants: [
      { es: "Clásico", en: "Classic" }
    ],
    defaultModifiers: [],
    tags: ["pvevp", "adclear", "invasion"]
  }
];

const MODIFIERS = [
  { id: "barrier", label: { es: "Barrera", en: "Barrier" }, tag: "champions", counters: ["anti_barrier"], icon: "./assets/barrier.png" },
  { id: "overload", label: { es: "Sobrecarga", en: "Overload" }, tag: "champions", counters: ["anti_overload"], icon: "./assets/overload.png" },
  { id: "unstoppable", label: { es: "Imparable", en: "Unstoppable" }, tag: "champions", counters: ["anti_unstoppable"], icon: "./assets/unstoppable.png" },
  { id: "match_game", label: { es: "Juego Igualado", en: "Match Game" }, tag: "survivability", counters: ["shield_match"] },
  { id: "limited_revives", label: { es: "Reanimaciones limitadas", en: "Limited Revives" }, tag: "survivability", counters: ["survivability"] },
  { id: "threat_solar", label: { es: "Amenaza Solar", en: "Solar Threat" }, tag: "threat", counters: ["resist_solar"] },
  { id: "threat_arc", label: { es: "Amenaza de Arco", en: "Arc Threat" }, tag: "threat", counters: ["resist_arc"] },
  { id: "threat_void", label: { es: "Amenaza de Vacío", en: "Void Threat" }, tag: "threat", counters: ["resist_void"] },
  { id: "surges_arc", label: { es: "Sobrecarga de Arco", en: "Arc Surge" }, tag: "surge", counters: ["arc"] },
  { id: "surges_solar", label: { es: "Sobrecarga Solar", en: "Solar Surge" }, tag: "surge", counters: ["solar"] },
  { id: "surges_void", label: { es: "Sobrecarga de Vacío", en: "Void Surge" }, tag: "surge", counters: ["void"] },
  { id: "surges_strand", label: { es: "Sobrecarga de Atadura", en: "Strand Surge" }, tag: "surge", counters: ["strand"] }
];

const INVENTORY_ITEMS = [
  // Exóticos (bungieName = nombre en inglés del manifest; name.es/name.en = nombres oficiales)
  { id: "exo_synthoceps", name: { es: "Síntoceps", en: "Synthoceps" }, bungieName: "Synthoceps", type: "exotic", class: "titan", tags: ["dps", "melee"] },
  { id: "exo_heart_inmost", name: { es: "Corazón de la Luz más Íntima", en: "Heart of Inmost Light" }, bungieName: "Heart of Inmost Light", type: "exotic", class: "titan", tags: ["survivability", "ability"] },
  { id: "exo_loreley", name: { es: "Yelmo Esplendor de Loreley", en: "Loreley Splendor Helm" }, bungieName: "Loreley Splendor Helm", type: "exotic", class: "titan", tags: ["survivability", "solar"] },
  { id: "exo_omnioculus", name: { es: "Omnioculus", en: "Omnioculus" }, bungieName: "Omnioculus", type: "exotic", class: "hunter", tags: ["support", "survivability", "void"] },
  { id: "exo_gyrfalcon", name: { es: "Cota Gerifalte", en: "Gyrfalcon's Hauberk" }, bungieName: "Gyrfalcon's Hauberk", type: "exotic", class: "hunter", tags: ["support", "void"] },
  { id: "exo_star_eater", name: { es: "Escamas de Devoraestrellas", en: "Star-Eater Scales" }, bungieName: "Star-Eater Scales", type: "exotic", class: "hunter", tags: ["dps", "arc", "solar"] },
  { id: "exo_cenotaph", name: { es: "Máscara Cenotafio", en: "Cenotaph Mask" }, bungieName: "Cenotaph Mask", type: "exotic", class: "warlock", tags: ["support", "heavy", "solar"] },
  { id: "exo_sunbracers", name: { es: "Brazaletes Solares", en: "Sunbracers" }, bungieName: "Sunbracers", type: "exotic", class: "warlock", tags: ["adclear", "solar"] },
  { id: "exo_osmiomancy", name: { es: "Guantes de Osmiomancia", en: "Osmiomancy Gloves" }, bungieName: "Osmiomancy Gloves", type: "exotic", class: "warlock", tags: ["adclear", "stasis"] },
  // Armas
  { id: "wp_wishender", name: { es: "Terminadeseos", en: "Wish-Ender" }, bungieName: "Wish-Ender", type: "weapon", tags: ["anti_barrier", "survivability"] },
  { id: "wp_arbalest", name: { es: "Arbalesta", en: "Arbalest" }, bungieName: "Arbalest", type: "weapon", tags: ["anti_barrier", "shield_match"] },
  { id: "wp_riptide", name: { es: "Aguas Revueltas", en: "Riptide" }, bungieName: "Riptide", type: "weapon", tags: ["anti_barrier", "stasis"] },
  { id: "wp_thunderlord", name: { es: "Señor del Trueno", en: "Thunderlord" }, bungieName: "Thunderlord", type: "weapon", tags: ["anti_overload", "dps", "arc", "adclear"] },
  { id: "wp_divinity", name: { es: "Divinidad", en: "Divinity" }, bungieName: "Divinity", type: "weapon", tags: ["support", "dps", "anti_overload"] },
  { id: "wp_tractor", name: { es: "Cañón a Tracción", en: "Tractor Cannon" }, bungieName: "Tractor Cannon", type: "weapon", tags: ["support", "dps"] },
  { id: "wp_microcosm", name: { es: "Microcosmos", en: "Microcosm" }, bungieName: "Microcosm", type: "weapon", tags: ["dps", "shield_match"] },
  { id: "wp_sunshot", name: { es: "Disparo Solar", en: "Sunshot" }, bungieName: "Sunshot", type: "weapon", tags: ["adclear", "solar"] },
  { id: "wp_graviton", name: { es: "Lanza Gravitatoria", en: "Lanza Gravitatoria" }, bungieName: "Lanza Gravitatoria", type: "weapon", tags: ["adclear", "void"] },
  { id: "wp_conditional", name: { es: "Finalidad Condicional", en: "Conditional Finality" }, bungieName: "Conditional Finality", type: "weapon", tags: ["dps", "solar", "stasis"] }
];

const BUILDS = [
  {
    id: "titan_strand_banner",
    name: "Titán Atadura · Banner of War",
    author: "Mara (comunidad)",
    class: "Titán",
    subclass: "Atadura",
    focus: ["survivability", "adclear"],
    tags: ["pve", "endgame", "survivability", "adclear", "strand"],
    counters: ["anti_barrier", "anti_unstoppable"],
    required: ["exo_synthoceps", "wp_wishender"],
    recommended: ["wp_riptide"],
    loadout: [
      { slot: "Subclase", item: "Atadura (Berserker) · Banner of War + Into the Fray" },
      { slot: "Exótico", item: "Synthoceps", id: "exo_synthoceps" },
      { slot: "Arma", item: "Terminadeseos (anti-barrera)", id: "wp_wishender" },
      { slot: "Energética", item: "Aguas Revueltas o fusil de fusión (campeones)", id: "wp_riptide" },
      { slot: "Pesada", item: "Ametralladora/espada según encuentro" },
      { slot: "Mods", item: "Resistencia al daño, Orbes de Poder, Font of Might" }
    ],
    why: [
      "Gran supervivencia sostenida para contenido difícil.",
      "Buen ad-clear con suspensión y daño cuerpo a cuerpo.",
      "Cubre campeones barrera/imparable con el set recomendado."
    ]
  },
  {
    id: "warlock_solar_cenotaph",
    name: "Hechicero Solar · Cenotafio de apoyo",
    author: "Nexa (comunidad)",
    class: "Hechicero",
    subclass: "Solar",
    focus: ["support", "dps"],
    tags: ["pve", "endgame", "support", "dps", "team", "solar"],
    counters: ["anti_barrier", "anti_unstoppable"],
    required: ["exo_cenotaph", "wp_divinity"],
    recommended: ["wp_arbalest"],
    loadout: [
      { slot: "Subclase", item: "Solar (Well of Radiance) · Helion / curación" },
      { slot: "Exótico", item: "Máscara Cenotafio", id: "exo_cenotaph" },
      { slot: "Arma", item: "Divinidad (debuff + soporte)", id: "wp_divinity" },
      { slot: "Alternativa", item: "Arbalesta para barreras/escudos", id: "wp_arbalest" },
      { slot: "Pesada", item: "Lanzacohetes/lineal de daño" },
      { slot: "Mods", item: "Generación de munición pesada, Font of Might solar" }
    ],
    why: [
      "Excelente para raids: apoyo, munición y pozo de radiancia.",
      "Mejora el DPS del equipo y aporta seguridad.",
      "Funciona muy bien cuando hay sobrecarga de Solar."
    ]
  },
  {
    id: "hunter_void_omni",
    name: "Cazador Vacío · Omnioculus invisible",
    author: "Riven (comunidad)",
    class: "Cazador",
    subclass: "Vacío",
    focus: ["support", "survivability"],
    tags: ["pve", "endgame", "support", "survivability", "void", "solo_friendly"],
    counters: ["anti_barrier"],
    required: ["exo_omnioculus", "wp_wishender"],
    recommended: ["wp_graviton"],
    loadout: [
      { slot: "Subclase", item: "Vacío (Nightstalker) · granadas de humo + invisibilidad" },
      { slot: "Exótico", item: "Omnioculus", id: "exo_omnioculus" },
      { slot: "Arma", item: "Terminadeseos o primaria con anti-barrera", id: "wp_wishender" },
      { slot: "Energética", item: "Arma de vacío para sinergia (ej. Lanza Gravitatoria)", id: "wp_graviton" },
      { slot: "Mods", item: "Resistencias, Recuperación, utilidad de orbes" }
    ],
    why: [
      "Muy segura para GMs y contenido difícil.",
      "Aporta invisibilidad y utilidad al equipo.",
      "Buena opción cuando la prioridad es sobrevivir."
    ]
  },
  {
    id: "warlock_solar_sunbracers",
    name: "Hechicero Solar · Sunbracers ad-clear",
    author: "Luz (comunidad)",
    class: "Hechicero",
    subclass: "Solar",
    focus: ["adclear", "survivability"],
    tags: ["pve", "adclear", "solar", "density", "casual"],
    counters: [],
    required: ["exo_sunbracers", "wp_sunshot"],
    recommended: [],
    loadout: [
      { slot: "Subclase", item: "Solar (Dawnblade) · granadas solares perpetuas" },
      { slot: "Exótico", item: "Brazaletes Solares", id: "exo_sunbracers" },
      { slot: "Arma", item: "Disparo Solar para limpiar oleadas", id: "wp_sunshot" },
      { slot: "Mods", item: "Mods de granada / Font of Might solar" }
    ],
    why: [
      "Limpieza de oleadas muy rápida.",
      "Brilla en actividades con mucha densidad de enemigos.",
      "Bajo esfuerzo de ejecución."
    ]
  },
  {
    id: "hunter_arc_thunder",
    name: "Cazador Arco · DPS con Thunderlord",
    author: "Kade (comunidad)",
    class: "Cazador",
    subclass: "Arco",
    focus: ["dps", "adclear"],
    tags: ["pve", "dps", "arc", "adclear"],
    counters: ["anti_overload"],
    required: ["exo_star_eater", "wp_thunderlord"],
    recommended: [],
    loadout: [
      { slot: "Subclase", item: "Arco (Gathering Storm) para DPS" },
      { slot: "Exótico", item: "Escamas de Devoraestrellas", id: "exo_star_eater" },
      { slot: "Pesada", item: "Señor del Trueno (anti-sobrecarga)", id: "wp_thunderlord" },
      { slot: "Mods", item: "Siphon de arco / amplificación" }
    ],
    why: [
      "Buen daño de súper y pesada.",
      "Thunderlord ayuda con sobrecarga y ad-clear.",
      "Encaja cuando hay sobrecarga de Arco."
    ]
  },
  {
    id: "hunter_void_gyrfalcon",
    name: "Cazador Vacío · Gyrfalcon soporte/DPS",
    author: "Mara (comunidad)",
    class: "Cazador",
    subclass: "Vacío",
    focus: ["support", "dps"],
    tags: ["pve", "support", "dps", "void", "team"],
    counters: ["anti_barrier"],
    required: ["exo_gyrfalcon", "wp_tractor"],
    recommended: ["wp_graviton"],
    loadout: [
      { slot: "Subclase", item: "Vacío (Nightstalker) · volátil + humo" },
      { slot: "Exótico", item: "Cota Gerifalte", id: "exo_gyrfalcon" },
      { slot: "Energética", item: "Cañón a Tracción para debuff", id: "wp_tractor" },
      { slot: "Primaria", item: "Arma de vacío para salir de invisibilidad", id: "wp_graviton" },
      { slot: "Mods", item: "Recolectores, recarga, utilidad de vacío" }
    ],
    why: [
      "Da debuff y soporte sin perder daño personal.",
      "Muy útil en encuentros de equipo.",
      "Sinergiza con sobrecargas de Vacío."
    ]
  },
  {
    id: "titan_solar_loreley",
    name: "Titán Solar · Loreley seguro",
    author: "Sol (comunidad)",
    class: "Titán",
    subclass: "Solar",
    focus: ["survivability", "adclear"],
    tags: ["pve", "survivability", "adclear", "solar", "solo_friendly"],
    counters: ["anti_unstoppable"],
    required: ["exo_loreley", "wp_sunshot"],
    recommended: [],
    loadout: [
      { slot: "Subclase", item: "Solar (Sunbreaker) · Sol Invictus + restauración" },
      { slot: "Exótico", item: "Yelmo Esplendor de Loreley", id: "exo_loreley" },
      { slot: "Arma", item: "Disparo Solar o solar para ad-clear", id: "wp_sunshot" },
      { slot: "Mods", item: "Resistencia solar, orbes, holster" }
    ],
    why: [
      "Muy difícil de matar en actividades difíciles.",
      "Buena opción para juego en solitario.",
      "Aprovecha sobrecargas/amenazas solares."
    ]
  },
  {
    id: "warlock_stasis_osmiomancy",
    name: "Hechicero Estasis · Osmiomancia control",
    author: "Nexa (comunidad)",
    class: "Hechicero",
    subclass: "Estasis",
    focus: ["adclear", "survivability"],
    tags: ["pve", "adclear", "control", "stasis", "endgame"],
    counters: ["anti_overload", "anti_unstoppable"],
    required: ["exo_osmiomancy", "wp_riptide"],
    recommended: [],
    loadout: [
      { slot: "Subclase", item: "Estasis (Shadebinder) · torretas de granada" },
      { slot: "Exótico", item: "Guantes de Osmiomancia", id: "exo_osmiomancy" },
      { slot: "Arma", item: "Fusión de estasis (Aguas Revueltas) para utilidad", id: "wp_riptide" },
      { slot: "Mods", item: "Cargas de luz, regeneración de granada" }
    ],
    why: [
      "Controla habitaciones enteras y congela amenazas.",
      "Aporta seguridad en contenido legendario.",
      "Puede cubrir campeones con armas/mods adecuados."
    ]
  },
  {
    id: "pvp_generic_crucible",
    name: "PvP · Build de duelo fiable",
    author: "CrucibleLab",
    class: "Cualquiera",
    subclass: "A elección",
    focus: ["duel", "neutral"],
    tags: ["pvp", "duel", "neutral"],
    counters: [],
    required: [],
    recommended: [],
    loadout: [
      { slot: "Subclase", item: "La que domines (prioriza neutral game)" },
      { slot: "Exótico", item: "Exótico que mejore duelo/supervivencia" },
      { slot: "Primaria", item: "Cañón de mano / pulso estable" },
      { slot: "Especial", item: "Fusión/escopeta según mapa" },
      { slot: "Stats", item: "Prioriza Recuperación/Resiliencia y manejo" }
    ],
    why: [
      "En PvP la consistencia pesa más que una build de moda.",
      "Ajusta el especial al mapa y al modo.",
      "Evita builds pensadas solo para PvE."
    ]
  }
];

// "Popularidad" simulada (en una versión real vendría del backend)
const COMMUNITY_LIKES = {
  "titan_strand_banner": 128,
  "warlock_solar_cenotaph": 96,
  "hunter_void_omni": 143,
  "warlock_solar_sunbracers": 84,
  "hunter_arc_thunder": 57,
  "hunter_void_gyrfalcon": 72,
  "titan_solar_loreley": 61,
  "warlock_stasis_osmiomancy": 39,
  "pvp_generic_crucible": 45
};

