// Curated Twitter/X accounts ported directly from Nexus/Priced (179 keepers).
// Priority video clippers sit at the top of each category so Reels scans hit high-signal video clips first.

export const CURATED_ACCOUNTS: Record<string, string[]> = {
  crypto: [
    // Breaking & news
    'AshCrypto', 'DeItaone', 'Cointelegraph', 'CoinDesk', 'CoinMarketCap',
    'WatcherGuru', 'MartiniGuyYT', 'CryptoKaleo',
    // On-chain & whale watchers
    'lookonchain', 'frankdegods', 'banditxbt', 'cz_binance', 'APompliano', 'balajis',
    // Trading & TA
    'Pentosh1', 'DonAlt', 'rektcapital', 'Jampzey',
    // DeFi builders & data
    'DefiLlama', 'haydenzadams', 'StaniKulechov',
    // Crypto x AI
    'roundtablespace',
  ],
  politics: [
    // ★ Priority clippers — scanned first every run
    'warmonitors', 'WarMonitorClips', 'sentdefender', 'clashreport', 'Visegrad24',
    'Acyn', 'MarioNawfal', 'CollinRugg', 'RNCResearch',
    'EndWokeness', 'CensoredMen', 'Breaking911',
    'AutisticClip', 'clippedszn', 'whitesocksclips',
    // Wire & major media
    'Reuters', 'FoxNews', 'cspan', 'TIME', 'ABC', 'KTLA',
    // DC insiders & reporters
    'axios', 'politico', 'PunchbowlNews', 'Overton_news',
    'mkraju', 'JakeTapper', 'KenRoth', 'ProPublica',
    // Pollsters & data
    'NateSilver538', 'Rasmussen_Poll',
    // Insiders & operatives
    'unusual_whales', 'JoshKraushaar', 'wendyp4545', 'BadlandsMedia_',
    'disclosetv',
    // Conservative
    'gc22gc', 'Bannons_WarRoom', 'seanhannity', 'realcandaceo',
    'dom_lucre', 'amconmag', 'realstewpeters', 'WhiteHouse',
    // Progressive
    'AOC', 'SenSanders', 'ProudSocialist',
    // State & regional
    'TexasTribune',
    // OSINT & geopolitics
    'Osint613', 'bricsinfo', 'RT_com', 'OC_Scanner',
    'AdameMedia', 'ME_Observer_', 'jvnior', 'tmt_arabic', 'upholdreality',
    // Aggregators
    'GlobeEyeNews', 'TheInsiderPaper', 'remarks',
    'factpostnews', 'GeneralMCNews',
    // Video commentary & clips
    'VigilantFox', 'atrupar', 'thechiefnerd',
    'JimHansonDC', 'cwebbonline', 'iAnonPatriot',
    'krystalball', 'megynkelly', 'RealAlexJones', 'joeroganhq',
    'ProjectLincoln', 'RpsAgainstTrump', 'afneil',
    'krassenstein', 'landpalestine', 'samanthataghoy', 'disclosureorg',
  ],
  macro: [
    // Core
    'KobeissiLetter', 'zerohedge', 'FirstSquawk',
    // Fed & econ data
    'DianeSwonk', 'charliebilello', 'stlouisfed',
    // Strategy & analysis
    'Micro2Macr0', 'MikybullCrypto', 'SvartHette', 'elerianm',
    'SpencerHakimian',
    // Video-focused macro
    'MilkRoadMacro', 'BrianFeroldi',
    // Other
    'dlacalle_IA', 'Stefan_B_Trades',
  ],
  sports: [
    // NBA
    'ShamsCharania', 'ChrisBHaynes', 'TheSteinLine', 'anthonyVslater',
    'ByJayKing', 'klchouinard',
    // NFL
    'AdamSchefter', 'RapSheet', 'TomPelissero', 'MikeGarafolo',
    'JayGlazer', 'schadjoe', 'TroyRenck', 'BoBrack',
    // MLB
    'JeffPassan', 'JonHeyman', 'PitchingNinja',
    // Soccer
    'FabrizioRomano', 'diMarzio',
    // F1
    'VincenzoLandino',
    // College
    'Rivals', 'CollegeFBPortal',
    // Esports / CS2
    'HLTVorg', 'TheCSTimes',
    // NHL
    'FriedgeHNIC', 'PierreVLeBrun',
    // MMA / UFC
    'arielhelwani',
    // Olympics / Multi-Sport
    'Olympics', 'Bachscore', 'iocmedia', 'TeamCanada',
    // Betting & general
    'BleacherReport', 'ESPN', 'EmmanuelAcho',
    'FadeAwayMedia', 'barstoolsports',
    'thehoopcentral', 'fullcourtpass', 'brickcenter_',
    // Combat sports
    'happypunch', 'champdsrds',
  ],
  weather: [
    // Severe & storm chasers
    'ryanhallyall', 'MatthewCappucci', 'MaxVelocityWX',
    'SCweather_wx', 'rushtropicalwx',
    // Hurricane & tropical
    'JimCantore',
    // Model & quant
    'judah47', 'NWSWPC', 'RyanMaue', 'CIMSS_satellite',
    // Official
    'NWS', 'NOAANSSL',
    // Other mets
    'wfaaweather', 'BigJoeBastardi',
  ],
  culture: [
    // Viral / street
    'SaycheeseDGTL', 'ViralVideos',
    // Hip-hop & rap
    'Akademiks', 'Rap', 'DailyLoud',
    // Pop culture & celeb
    'PopCrave', 'PopBase', 'TheShadeRoom', 'Bossip',
    // Music industry
    'billboard', 'pitchfork', 'Complex',
    // Entertainment trade
    'THR', 'Variety',
    // Viral & memes
    'DramaAlert', 'Fasc1nate', 'HeatCulture13',
    'EsposaViral', 'VintageFB',
    'xxl', 'tmz', 'fearedbuck', 'killakreww',
  ],
  tech: [
    // AI labs & official
    'AnthropicAI', 'OpenAI', 'GoogleAI', 'NVIDIAAI',
    // AI researchers & builders
    'gdb', 'karpathy', 'mattshumer_',
    // Tech leaders
    'pmarca',
    // Tech media
    'TechCrunch', 'WIRED', 'verge', 'chrissyfarr', 'oliviasolon',
    // Data & analytics
    'Ronald_vanLoon', 'KirkDBorne', 'baxiabhishek',
    // AI research & education
    'shiri_shh', 'furkangozukara',
  ],
  polymarket: [
    // Official platforms
    'Polymarket', 'Kalshi',
    // Prediction market natives
    '0x_Discover', 'CarOnPolymarket', 'MrWhale',
    // Commentary & data
    'nikitabier', 'LunarCrush', 'AlliumLabs', 'Barchart', 'neilksethi',
    // Breaking alerts
    'rawsalerts',
  ],
}
