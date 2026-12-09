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
    { id: 'chicago-pd-zone-1', name: 'Chicago PD — Zone 1', group: 'Major Cities', url: 'https://broadcastify.cdnstream1.com/14439', freq: '460.5', loc: 'Chicago, IL — Police Zone 1' },
    { id: 'chicago-pd-zones-2-3', name: 'Chicago PD — Zones 2/3', group: 'Major Cities', url: 'https://broadcastify.cdnstream1.com/14440', freq: '460.4', loc: 'Chicago, IL — Police Zones 2 & 3' },
    { id: 'lapd-dispatch', name: 'LAPD Dispatch', group: 'Major Cities', url: 'https://broadcastify.cdnstream1.com/32318', freq: '476.6', loc: 'Los Angeles, CA — LAPD' },
    { id: 'nypd-central', name: 'NYPD Central', group: 'Major Cities', url: 'https://broadcastify.cdnstream1.com/15096', freq: '482.3', loc: 'New York, NY — NYPD' },
    { id: 'houston-pd', name: 'Houston PD', group: 'Major Cities', url: 'https://broadcastify.cdnstream1.com/26096', freq: '453.2', loc: 'Houston, TX — Police' },
    { id: 'phoenix-pd', name: 'Phoenix PD', group: 'Major Cities', url: 'https://broadcastify.cdnstream1.com/38422', freq: '471.8', loc: 'Phoenix, AZ — Police' },
    { id: 'san-francisco-pd-fire', name: 'San Francisco PD/Fire', group: 'Major Cities', url: 'https://broadcastify.cdnstream1.com/13544', freq: '466.1', loc: 'San Francisco, CA — Police/Fire' },
    { id: 'denver-pd', name: 'Denver PD', group: 'Major Cities', url: 'https://broadcastify.cdnstream1.com/31083', freq: '458.9', loc: 'Denver, CO — Police Dispatch' },
    { id: 'atlanta-pd', name: 'Atlanta PD', group: 'Major Cities', url: 'https://broadcastify.cdnstream1.com/20601', freq: '462.4', loc: 'Atlanta, GA — Police Zone 5' },
    { id: 'dallas-pd', name: 'Dallas PD', group: 'Major Cities', url: 'https://broadcastify.cdnstream1.com/13926', freq: '464.3', loc: 'Dallas, TX — Police Dispatch' },
    { id: 'philadelphia-pd', name: 'Philadelphia PD', group: 'Major Cities', url: 'https://broadcastify.cdnstream1.com/33284', freq: '469.7', loc: 'Philadelphia, PA — Police' },
    { id: 'san-antonio-pd', name: 'San Antonio PD', group: 'Major Cities', url: 'https://broadcastify.cdnstream1.com/30510', freq: '457.5', loc: 'San Antonio, TX — Police' },
    { id: 'san-diego-pd', name: 'San Diego PD', group: 'Major Cities', url: 'https://broadcastify.cdnstream1.com/26555', freq: '463.8', loc: 'San Diego, CA — Police Dispatch' },
    { id: 'austin-pd', name: 'Austin PD', group: 'Major Cities', url: 'https://broadcastify.cdnstream1.com/25498', freq: '470.2', loc: 'Austin, TX — Police' },
    { id: 'detroit-pd', name: 'Detroit PD', group: 'Major Cities', url: 'https://broadcastify.cdnstream1.com/4603', freq: '455.1', loc: 'Detroit, MI — Police' },
    { id: 'seattle-pd', name: 'Seattle PD', group: 'Major Cities', url: 'https://broadcastify.cdnstream1.com/17868', freq: '461.6', loc: 'Seattle, WA — Police' },
    { id: 'nashville-pd', name: 'Nashville PD', group: 'Major Cities', url: 'https://broadcastify.cdnstream1.com/21263', freq: '474.3', loc: 'Nashville, TN — Police' },
    { id: 'baltimore-pd', name: 'Baltimore PD', group: 'Major Cities', url: 'https://broadcastify.cdnstream1.com/14747', freq: '468.9', loc: 'Baltimore, MD — Police' },
    { id: 'las-vegas-metro-pd', name: 'Las Vegas Metro PD', group: 'Major Cities', url: 'https://broadcastify.cdnstream1.com/30279', freq: '459.4', loc: 'Las Vegas, NV — Metro Police' },
    { id: 'portland-pd', name: 'Portland PD', group: 'Major Cities', url: 'https://broadcastify.cdnstream1.com/22380', freq: '472.1', loc: 'Portland, OR — Police' },
    { id: 'miami-pd', name: 'Miami PD', group: 'Major Cities', url: 'https://broadcastify.cdnstream1.com/269', freq: '465.8', loc: 'Miami, FL — Police Dispatch' },
    { id: 'milwaukee-pd', name: 'Milwaukee PD', group: 'Major Cities', url: 'https://broadcastify.cdnstream1.com/14434', freq: '454.7', loc: 'Milwaukee, WI — Police' },
    { id: 'minneapolis-pd', name: 'Minneapolis PD', group: 'Major Cities', url: 'https://broadcastify.cdnstream1.com/36309', freq: '477.3', loc: 'Minneapolis, MN — Police' },
    { id: 'new-orleans-pd', name: 'New Orleans PD', group: 'Major Cities', url: 'https://broadcastify.cdnstream1.com/21038', freq: '467.6', loc: 'New Orleans, LA — Police' },
    { id: 'cleveland-pd', name: 'Cleveland PD', group: 'Major Cities', url: 'https://broadcastify.cdnstream1.com/18498', freq: '451.9', loc: 'Cleveland, OH — Police' },
    { id: 'cook-county-sheriff-il', name: 'Cook County Sheriff (IL)', group: 'County / State', url: 'https://broadcastify.cdnstream1.com/8385', freq: '473.5', loc: 'Cook County, IL — Sheriff' },
    { id: 'broward-county-sheriff-fl', name: 'Broward County Sheriff (FL)', group: 'County / State', url: 'https://broadcastify.cdnstream1.com/3578', freq: '456.2', loc: 'Broward County, FL — Sheriff' },
    { id: 'orange-county-sheriff-ca', name: 'Orange County Sheriff (CA)', group: 'County / State', url: 'https://broadcastify.cdnstream1.com/2774', freq: '478.4', loc: 'Orange County, CA — Sheriff/CHP' },
    { id: 'multnomah-county-sheriff-or', name: 'Multnomah County Sheriff (OR)', group: 'County / State', url: 'https://broadcastify.cdnstream1.com/22380', freq: '462.9', loc: 'Multnomah County, OR — Sheriff' },
    { id: 'harris-county-sheriff-tx', name: 'Harris County Sheriff (TX)', group: 'County / State', url: 'https://broadcastify.cdnstream1.com/18886', freq: '475.1', loc: 'Harris County, TX — Sheriff' },
    { id: 'maricopa-county-sheriff-az', name: 'Maricopa County Sheriff (AZ)', group: 'County / State', url: 'https://broadcastify.cdnstream1.com/12986', freq: '464.8', loc: 'Maricopa County, AZ — Sheriff' },
    { id: 'florida-highway-patrol', name: 'Florida Highway Patrol', group: 'County / State', url: 'https://broadcastify.cdnstream1.com/1702', freq: '458.3', loc: 'Florida — Highway Patrol' },
    { id: 'chp-los-angeles', name: 'CHP — Los Angeles', group: 'County / State', url: 'https://broadcastify.cdnstream1.com/24295', freq: '469.1', loc: 'California — Highway Patrol LA' },
    { id: 'illinois-state-police', name: 'Illinois State Police', group: 'County / State', url: 'https://broadcastify.cdnstream1.com/12580', freq: '479.6', loc: 'Illinois — State Police' },
    { id: 'texas-dps', name: 'Texas DPS', group: 'County / State', url: 'https://broadcastify.cdnstream1.com/14601', freq: '452.7', loc: 'Texas — DPS / Highway Patrol' },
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
