// ============================================
// LOFI COPS — Feed lists (data only)
// ============================================
// Plain script, no modules: defines the global LOFI_COPS_FEEDS so the page
// works from file:// and any static host. app.js builds the <select> menus
// from this file; edit feeds here, not in index.html.
//
// Entry schema:
//   id    (required) unique within its list; stored in localStorage to
//         remember the last selection, so keep it stable once published
//   name  (required) text shown in the dropdown
//   group (required) dropdown section; sections appear in first-seen order
//   url   (required) stream URL (https strongly preferred)
//   loc   (scanner)  location line shown under the frequency display
//   freq  (scanner)  decorative frequency readout, e.g. '460.5'
//   title (music)    "now playing" text
//   cors  (optional) false = known to send no Access-Control-Allow-Origin
//         header, so skip the visualizer upgrade attempt entirely.
//         true or omitted = let the player find out by itself (it always
//         starts with plain playback, so a wrong value never costs audio).

window.LOFI_COPS_FEEDS = {
  scanner: [
    // Nashville / Williamson County, TN. Feed IDs come from Broadcastify's own
    // feed pages (found by web search, 2026-12-15); the stream URLs are NOT
    // verified. Broadcastify's notes say Metro Fire is mostly encrypted and
    // the Metro Police feed was taken offline. Williamson County agencies are
    // only on Broadcastify Calls, which has no stream URL to play here.
    { id: 'nashville-metro-fire-public-safety', name: 'Metro Nashville Fire / Public Safety (untested, mostly encrypted)', group: 'Nashville / Williamson County, TN', url: 'https://broadcastify.cdnstream1.com/22471', loc: 'Nashville, TN — Metro Fire / Public Safety · Broadcastify feed 22471' },
    { id: 'nashville-metro-police-dispatch', name: 'Metro Nashville Police Dispatch (untested, reported offline)', group: 'Nashville / Williamson County, TN', url: 'https://broadcastify.cdnstream1.com/23321', loc: 'Nashville, TN — Metro Police Dispatch · Broadcastify feed 23321' },
    // Verified: each URL below returned HTTP 200 audio/mpeg and played in Chromium on 2026-12-09.
    { id: 'columbia-montour-counties-pa-fire-ems', name: 'Columbia / Montour Counties, PA Fire, EMS', group: 'Verified live · Independent', url: 'https://stream.rcast.net/209051', freq: '472.7', loc: 'Columbia / Montour Counties, PA Fire, EMS' },
    { id: 'perth-western-australia-fire-and-rescue', name: 'Perth, Western Australia Fire and Rescue', group: 'Verified live · Independent', url: 'https://stream.warsug.info/WARSUG', freq: '469.3', loc: 'Perth, Western Australia Fire and Rescue', cors: false },
    { id: 'san-mateo-ca-fire-dispatch', name: 'San Mateo, CA Fire Dispatch', group: 'Verified live · Independent', url: 'https://cast1.sql2.smrn.com/7401/', freq: '464.8', loc: 'San Mateo, CA Fire Dispatch' },
    { id: 'albany-colonie-ny-police-fire-ems', name: 'Albany / Colonie, NY Police, Fire, EMS', group: 'Verified live · Broadcastify relays', url: 'https://audio3.broadcastify.com/374006895.mp3', freq: '476.3', loc: 'Albany / Colonie, NY Police, Fire, EMS' },
    { id: 'bedford-fulton-counties-pa-ems-fire', name: 'Bedford / Fulton Counties, PA, EMS, Fire', group: 'Verified live · Broadcastify relays', url: 'https://audio1.broadcastify.com/741091107.mp3', freq: '454.9', loc: 'Bedford / Fulton Counties, PA, EMS, Fire' },
    { id: 'boulder-county-co-sheriff-fire', name: 'Boulder County, CO Sheriff, Fire', group: 'Verified live · Broadcastify relays', url: 'https://audio1.broadcastify.com/co_boulder', freq: '463.1', loc: 'Boulder County, CO Sheriff, Fire' },
    { id: 'cleveland-bradley-county-tn-sheriff-poli', name: 'Cleveland / Bradley County, TN Sheriff, Police, Fire', group: 'Verified live · Broadcastify relays', url: 'https://audio3.broadcastify.com/521511100.mp3', freq: '482.4', loc: 'Cleveland / Bradley County, TN Sheriff, Police, Fire' },
    { id: 'clinton-county-ny-fire-ems-highway-dot', name: 'Clinton County, NY Fire, EMS, Highway DOT', group: 'Verified live · Broadcastify relays', url: 'https://audio9.broadcastify.com/252721713.mp3', freq: '467.9', loc: 'Clinton County, NY Fire, EMS, Highway DOT' },
    { id: 'columbus-franklin-county-oh-fire-ems', name: 'Columbus / Franklin County, OH Fire, EMS', group: 'Verified live · Broadcastify relays', url: 'https://audio9.broadcastify.com/911335154.mp3', freq: '484.9', loc: 'Columbus / Franklin County, OH Fire, EMS' },
    { id: 'hardin-county-ky-fire-ems', name: 'Hardin County, KY Fire, EMS', group: 'Verified live · Broadcastify relays', url: 'https://audio1.broadcastify.com/842917121.mp3', freq: '463.3', loc: 'Hardin County, KY Fire, EMS' },
    { id: 'howard-county-in-sheriff-police-fire-ems', name: 'Howard County, IN Sheriff, Police, Fire, EMS', group: 'Verified live · Broadcastify relays', url: 'https://audio9.broadcastify.com/268530613.mp3', freq: '452.7', loc: 'Howard County, IN Sheriff, Police, Fire, EMS' },
    { id: 'jackson-county-ok-police-fire-ems', name: 'Jackson County, OK Police, Fire, EMS', group: 'Verified live · Broadcastify relays', url: 'https://audio1.broadcastify.com/826767365.mp3', freq: '472.5', loc: 'Jackson County, OK Police, Fire, EMS' },
    { id: 'kittitas-county-wa-public-safety', name: 'Kittitas County, WA Public Safety', group: 'Verified live · Broadcastify relays', url: 'https://audio3.broadcastify.com/743884564', freq: '458.4', loc: 'Kittitas County, WA Public Safety' },
    { id: 'licking-county-oh-public-safety', name: 'Licking County, OH Public Safety', group: 'Verified live · Broadcastify relays', url: 'https://audio1.broadcastify.com/912563219.mp3', freq: '450.3', loc: 'Licking County, OH Public Safety' },
    { id: 'otsego-delaware-chenango-counties-ny-she', name: 'Otsego / Delaware / Chenango Counties, NY Sheriff, Fire, EMS, State Police', group: 'Verified live · Broadcastify relays', url: 'https://audio1.broadcastify.com/169668507.mp3', freq: '478.4', loc: 'Otsego / Delaware / Chenango Counties, NY Sheriff, Fire, EMS, State Police' },
    { id: 'sim-montreal-qc-canada-fire', name: 'SIM Montreal, QC, Canada Fire', group: 'Verified live · Broadcastify relays', url: 'https://audio1.broadcastify.com/610588345', freq: '471.6', loc: 'SIM Montreal, QC, Canada Fire' },
    { id: 'saline-county-ar-police-fire-ems-and-awn', name: 'Saline County, AR Police Fire EMS and AWN', group: 'Verified live · Broadcastify relays', url: 'https://audio1.broadcastify.com/893281668', freq: '459.8', loc: 'Saline County, AR Police Fire EMS and AWN' },
    { id: 'san-benito-county-ca-sheriff-police-beu', name: 'San Benito County, CA Sheriff, Police, BEU CAL FIRE', group: 'Verified live · Broadcastify relays', url: 'https://audio3.broadcastify.com/715684383.mp3', freq: '466.2', loc: 'San Benito County, CA Sheriff, Police, BEU CAL FIRE' },
    { id: 'sangamon-county-il-sheriff-police-state', name: 'Sangamon County, IL Sheriff, Police, State Police', group: 'Verified live · Broadcastify relays', url: 'https://audio3.broadcastify.com/sangamon.mp3', freq: '472.8', loc: 'Sangamon County, IL Sheriff, Police, State Police' },
    { id: 'sherbrooke-fire-department', name: 'Sherbrooke Fire Department', group: 'Verified live · Broadcastify relays', url: 'https://audio3.broadcastify.com/347864155.mp3', freq: '470.8', loc: 'Sherbrooke Fire Department' },
    { id: 'thurston-county-wa-fire-ems-police-sheri', name: 'Thurston County, WA Fire, EMS, Police, Sheriff', group: 'Verified live · Broadcastify relays', url: 'https://audio1.broadcastify.com/614867495.mp3', freq: '468.2', loc: 'Thurston County, WA Fire, EMS, Police, Sheriff' },
    { id: 'tuscarawas-county-oh-fire-ems', name: 'Tuscarawas County, OH Fire, EMS', group: 'Verified live · Broadcastify relays', url: 'https://audio1.broadcastify.com/185649591.mp3', freq: '484.6', loc: 'Tuscarawas County, OH Fire, EMS' },
    { id: 'upper-valley-area-local-police-and-fire', name: 'Upper Valley Area Local Police and Fire', group: 'Verified live · Broadcastify relays', url: 'https://audio3.broadcastify.com/375638077.mp3', freq: '452.8', loc: 'Upper Valley Area Local Police and Fire' },
    { id: 'vallejo-ca-police-fire', name: 'Vallejo, CA Police, Fire', group: 'Verified live · Broadcastify relays', url: 'https://audio1.broadcastify.com/ca_vallejo.mp3', freq: '466.2', loc: 'Vallejo, CA Police, Fire' },
    { id: 'victoria-australia-cfa-district-14', name: 'Victoria, Australia - CFA District 14', group: 'Verified live · Broadcastify relays', url: 'https://audio3.broadcastify.com/980282616.mp3', freq: '466.5', loc: 'Victoria, Australia - CFA District 14' },
    { id: 'weld-county-co-sheriff-fire-ems', name: 'Weld County, CO Sheriff, Fire, EMS', group: 'Verified live · Broadcastify relays', url: 'https://audio1.broadcastify.com/co_weld.mp3', freq: '475.6', loc: 'Weld County, CO Sheriff, Fire, EMS' },
    // Not verified: the original big-city entries. Their host could not be reached from the test machine.
    { id: 'chicago-pd-zone-1', name: 'Chicago PD — Zone 1', group: 'Untested · Big cities', url: 'https://broadcastify.cdnstream1.com/14439', freq: '460.5', loc: 'Chicago, IL — Police Zone 1' },
    { id: 'chicago-pd-zones-2-3', name: 'Chicago PD — Zones 2/3', group: 'Untested · Big cities', url: 'https://broadcastify.cdnstream1.com/14440', freq: '460.4', loc: 'Chicago, IL — Police Zones 2 & 3' },
    { id: 'lapd-dispatch', name: 'LAPD Dispatch', group: 'Untested · Big cities', url: 'https://broadcastify.cdnstream1.com/32318', freq: '476.6', loc: 'Los Angeles, CA — LAPD' },
    { id: 'nypd-central', name: 'NYPD Central', group: 'Untested · Big cities', url: 'https://broadcastify.cdnstream1.com/15096', freq: '482.3', loc: 'New York, NY — NYPD' },
    { id: 'houston-pd', name: 'Houston PD', group: 'Untested · Big cities', url: 'https://broadcastify.cdnstream1.com/26096', freq: '453.2', loc: 'Houston, TX — Police' },
    { id: 'phoenix-pd', name: 'Phoenix PD', group: 'Untested · Big cities', url: 'https://broadcastify.cdnstream1.com/38422', freq: '471.8', loc: 'Phoenix, AZ — Police' },
    { id: 'san-francisco-pd-fire', name: 'San Francisco PD/Fire', group: 'Untested · Big cities', url: 'https://broadcastify.cdnstream1.com/13544', freq: '466.1', loc: 'San Francisco, CA — Police/Fire' },
    { id: 'denver-pd', name: 'Denver PD', group: 'Untested · Big cities', url: 'https://broadcastify.cdnstream1.com/31083', freq: '458.9', loc: 'Denver, CO — Police Dispatch' },
    { id: 'atlanta-pd', name: 'Atlanta PD', group: 'Untested · Big cities', url: 'https://broadcastify.cdnstream1.com/20601', freq: '462.4', loc: 'Atlanta, GA — Police Zone 5' },
    { id: 'dallas-pd', name: 'Dallas PD', group: 'Untested · Big cities', url: 'https://broadcastify.cdnstream1.com/13926', freq: '464.3', loc: 'Dallas, TX — Police Dispatch' },
    { id: 'philadelphia-pd', name: 'Philadelphia PD', group: 'Untested · Big cities', url: 'https://broadcastify.cdnstream1.com/33284', freq: '469.7', loc: 'Philadelphia, PA — Police' },
    { id: 'san-antonio-pd', name: 'San Antonio PD', group: 'Untested · Big cities', url: 'https://broadcastify.cdnstream1.com/30510', freq: '457.5', loc: 'San Antonio, TX — Police' },
    { id: 'san-diego-pd', name: 'San Diego PD', group: 'Untested · Big cities', url: 'https://broadcastify.cdnstream1.com/26555', freq: '463.8', loc: 'San Diego, CA — Police Dispatch' },
    { id: 'austin-pd', name: 'Austin PD', group: 'Untested · Big cities', url: 'https://broadcastify.cdnstream1.com/25498', freq: '470.2', loc: 'Austin, TX — Police' },
    { id: 'detroit-pd', name: 'Detroit PD', group: 'Untested · Big cities', url: 'https://broadcastify.cdnstream1.com/4603', freq: '455.1', loc: 'Detroit, MI — Police' },
    { id: 'seattle-pd', name: 'Seattle PD', group: 'Untested · Big cities', url: 'https://broadcastify.cdnstream1.com/17868', freq: '461.6', loc: 'Seattle, WA — Police' },
    { id: 'baltimore-pd', name: 'Baltimore PD', group: 'Untested · Big cities', url: 'https://broadcastify.cdnstream1.com/14747', freq: '468.9', loc: 'Baltimore, MD — Police' },
    { id: 'las-vegas-metro-pd', name: 'Las Vegas Metro PD', group: 'Untested · Big cities', url: 'https://broadcastify.cdnstream1.com/30279', freq: '459.4', loc: 'Las Vegas, NV — Metro Police' },
    { id: 'portland-pd', name: 'Portland PD', group: 'Untested · Big cities', url: 'https://broadcastify.cdnstream1.com/22380', freq: '472.1', loc: 'Portland, OR — Police' },
    { id: 'miami-pd', name: 'Miami PD', group: 'Untested · Big cities', url: 'https://broadcastify.cdnstream1.com/269', freq: '465.8', loc: 'Miami, FL — Police Dispatch' },
    { id: 'milwaukee-pd', name: 'Milwaukee PD', group: 'Untested · Big cities', url: 'https://broadcastify.cdnstream1.com/14434', freq: '454.7', loc: 'Milwaukee, WI — Police' },
    { id: 'minneapolis-pd', name: 'Minneapolis PD', group: 'Untested · Big cities', url: 'https://broadcastify.cdnstream1.com/36309', freq: '477.3', loc: 'Minneapolis, MN — Police' },
    { id: 'new-orleans-pd', name: 'New Orleans PD', group: 'Untested · Big cities', url: 'https://broadcastify.cdnstream1.com/21038', freq: '467.6', loc: 'New Orleans, LA — Police' },
    { id: 'cleveland-pd', name: 'Cleveland PD', group: 'Untested · Big cities', url: 'https://broadcastify.cdnstream1.com/18498', freq: '451.9', loc: 'Cleveland, OH — Police' },
    { id: 'cook-county-sheriff-il', name: 'Cook County Sheriff (IL)', group: 'Untested · County and state', url: 'https://broadcastify.cdnstream1.com/8385', freq: '473.5', loc: 'Cook County, IL — Sheriff' },
    { id: 'broward-county-sheriff-fl', name: 'Broward County Sheriff (FL)', group: 'Untested · County and state', url: 'https://broadcastify.cdnstream1.com/3578', freq: '456.2', loc: 'Broward County, FL — Sheriff' },
    { id: 'orange-county-sheriff-ca', name: 'Orange County Sheriff (CA)', group: 'Untested · County and state', url: 'https://broadcastify.cdnstream1.com/2774', freq: '478.4', loc: 'Orange County, CA — Sheriff/CHP' },
    { id: 'multnomah-county-sheriff-or', name: 'Multnomah County Sheriff (OR)', group: 'Untested · County and state', url: 'https://broadcastify.cdnstream1.com/22380', freq: '462.9', loc: 'Multnomah County, OR — Sheriff' },
    { id: 'harris-county-sheriff-tx', name: 'Harris County Sheriff (TX)', group: 'Untested · County and state', url: 'https://broadcastify.cdnstream1.com/18886', freq: '475.1', loc: 'Harris County, TX — Sheriff' },
    { id: 'maricopa-county-sheriff-az', name: 'Maricopa County Sheriff (AZ)', group: 'Untested · County and state', url: 'https://broadcastify.cdnstream1.com/12986', freq: '464.8', loc: 'Maricopa County, AZ — Sheriff' },
    { id: 'florida-highway-patrol', name: 'Florida Highway Patrol', group: 'Untested · County and state', url: 'https://broadcastify.cdnstream1.com/1702', freq: '458.3', loc: 'Florida — Highway Patrol' },
    { id: 'chp-los-angeles', name: 'CHP — Los Angeles', group: 'Untested · County and state', url: 'https://broadcastify.cdnstream1.com/24295', freq: '469.1', loc: 'California — Highway Patrol LA' },
    { id: 'illinois-state-police', name: 'Illinois State Police', group: 'Untested · County and state', url: 'https://broadcastify.cdnstream1.com/12580', freq: '479.6', loc: 'Illinois — State Police' },
    { id: 'texas-dps', name: 'Texas DPS', group: 'Untested · County and state', url: 'https://broadcastify.cdnstream1.com/14601', freq: '452.7', loc: 'Texas — DPS / Highway Patrol' },
  ],

  music: [
    // Each URL returned HTTP 200 audio/mpeg when probed on 2026-12-09.
    // BOX Lofi's final response carries no CORS header, hence cors: false.
    { id: 'code-radio', name: 'Code Radio (freeCodeCamp)', group: 'Lofi & Chill', url: 'https://coderadio-admin-v2.freecodecamp.org/listen/coderadio/radio.mp3', title: 'Code Radio — lofi / jazzy beats' },
    { id: 'lofi-radio', name: 'BOX Lofi Radio', group: 'Lofi & Chill', url: 'https://play.streamafrica.net/lofiradio', title: 'BOX Lofi Radio', cors: false },
    { id: 'iloveradio-lofi', name: 'I Love Chillhop', group: 'Lofi & Chill', url: 'https://streams.ilovemusic.de/iloveradio17.mp3', title: 'I Love Chillhop — iLoveRadio' },
    { id: 'nightride', name: 'Nightride FM', group: 'Synthwave', url: 'https://stream.nightride.fm/nightride.mp3', title: 'Nightride FM — synthwave' },
    { id: 'nightride-chillsynth', name: 'Nightride Chillsynth', group: 'Synthwave', url: 'https://stream.nightride.fm/chillsynth.mp3', title: 'Nightride FM — chillsynth' },
    { id: 'nightride-datawave', name: 'Nightride Datawave', group: 'Synthwave', url: 'https://stream.nightride.fm/datawave.mp3', title: 'Nightride FM — datawave' },
    { id: 'nightwave-plaza', name: 'Nightwave Plaza', group: 'Synthwave', url: 'https://radio.plaza.one/mp3', title: 'Nightwave Plaza — vaporwave' },
    { id: 'ambient-sleeping-pill', name: 'Ambient Sleeping Pill', group: 'Ambient', url: 'https://radio.stereoscenic.com/asp-s', title: 'Ambient Sleeping Pill' },
    { id: 'am-ambient', name: 'a.m. ambient', group: 'Ambient', url: 'https://radio.stereoscenic.com/ama-s', title: 'a.m. ambient' },
    { id: 'moss-garden', name: 'Moss Garden', group: 'Ambient', url: 'https://radio.moss.garden/listen/moss_garden/radio.mp3', title: 'Moss Garden — ambient' },
  ],
};
