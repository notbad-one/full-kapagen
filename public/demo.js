import { twitchEmote } from "./chat.js";
import { twemoji } from "./twemoji.js";

export const demoEmotes = [
  { source: "seventv", name: "peepoHey", url: "https://cdn.7tv.app/emote/01FNEY98Y8000EJT2EVEY3DXJZ/3x.webp" },
  { source: "bttv", name: "catJAM", url: "https://cdn.betterttv.net/emote/5fa8f232eca18f6455c2b2e1/3x" },
  twitchEmote("425618", "LUL"),
  { source: "seventv", name: "PartyParrot", url: "https://cdn.7tv.app/emote/01FKXHN0JR0008TM5NY9QEGD84/3x.webp" },
  { source: "ffz", name: "WideHard", url: "https://cdn.frankerfacez.com/emote/246878/4" },
  twitchEmote("25", "Kappa"),
  { source: "seventv", name: "peepoHappy", url: "https://cdn.7tv.app/emote/01GCW60HF80003A7ECGBKF859Y/3x.webp" },
  { source: "bttv", name: "monkaS", url: "https://cdn.betterttv.net/emote/56e9f494fff3cc5c35e5287e/3x" },
  { source: "ffz", name: "MikuSway", url: "https://cdn.frankerfacez.com/emote/723102/animated/4" },
  twemoji("🥳"),
];
