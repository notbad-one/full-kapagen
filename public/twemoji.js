const cdn = "https://cdn.jsdelivr.net/gh/jdecked/twemoji@17.0.3/assets/svg/";
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const emojiPresentation = /\p{Emoji_Presentation}|\p{Emoji}\uFE0F|[#*0-9]\uFE0F?\u20E3/u;
const keycapWithoutSelector = /^[#*0-9]\u20E3$/u;

let rgiEmoji;
try {
  rgiEmoji = new RegExp("^\\p{RGI_Emoji}$", "v");
} catch {
  // Some OBS browser sources support grapheme segmentation but lack Unicode string properties.
}

export function twemoji(name) {
  const isEmoji = rgiEmoji
    ? rgiEmoji.test(name) || keycapWithoutSelector.test(name)
    : emojiPresentation.test(name) && !name.includes("\uFE0E");
  if (!isEmoji) return null;
  const asset = name.includes("\u200D") ? name : name.replaceAll("\uFE0F", "");
  const id = Array.from(asset, (character) => character.codePointAt(0).toString(16)).join("-");
  return { source: "emoji", name, id, url: `${cdn}${id}.svg` };
}

export function* emojiIn(text) {
  if (!emojiPresentation.test(text)) return;
  for (const { segment, index } of graphemes.segment(text)) {
    const emote = twemoji(segment);
    if (emote) yield { index, emote };
  }
}
