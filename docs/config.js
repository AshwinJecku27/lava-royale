// Lava Royale settings for whoever deploys the site.
//
// LAVA_SERVER: address of your deployed copy of server.js (see "Relay server" in the README), for example
//   'https://lava-royale.onrender.com'
// When it's set, rooms also work on networks that block direct peer-to-peer connections (school or office Wi-Fi):
// game traffic falls back to a relay on that server over ordinary HTTPS. Players can also paste an address under
// Settings → Relay server, or open the game with ?server=https://… in the link.
window.LAVA_SERVER = window.LAVA_SERVER || 'https://lava-royale.onrender.com';
