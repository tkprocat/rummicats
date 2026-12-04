// Links in chat messages that get a player of their own, shared by the server tests (require) and the browser
// (<script>). Only the video id and start time are taken from what someone typed: the address the browser loads is
// always built here, from a fixed host, so a message can never point the page anywhere else.
(function (exports) {
  const HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be', 'www.youtu.be']);
  const ID = /^[A-Za-z0-9_-]{11}$/;
  const MAX_START = 24 * 3600;

  // A start time as YouTube writes it: "90", "90s", "1m30s" or "1h2m3s". Anything else means from the beginning.
  function seconds(t) {
    const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/.exec(String(t || ''));
    if (!m || !t) return 0;
    const s = (Number(m[1]) || 0) * 3600 + (Number(m[2]) || 0) * 60 + (Number(m[3]) || 0);
    return s > 0 && s <= MAX_START ? s : 0;
  }

  // The video a single link points to, as { id, start }, or null if it isn't a YouTube video link.
  function youtubeVideo(link) {
    let url;
    try {
      url = new URL(/^https?:\/\//i.test(link) ? link : `https://${link}`);
    } catch (e) {
      return null;
    }
    if (!/^https?:$/.test(url.protocol) || !HOSTS.has(url.hostname.toLowerCase())) return null;
    const parts = url.pathname.split('/').filter(Boolean);
    let id = null;
    if (url.hostname.toLowerCase().endsWith('youtu.be')) id = parts[0];
    else if (parts[0] === 'watch') id = url.searchParams.get('v');
    else if (['shorts', 'embed', 'live', 'v'].includes(parts[0])) id = parts[1];
    if (!id || !ID.test(id)) return null;
    return { id, start: seconds(url.searchParams.get('t') || url.searchParams.get('start')) };
  }

  // The first YouTube video linked in a message, or null. Links may come with or without https://, but must start a
  // word, so notyoutube.com or a path like evil.example/youtube.com/... never counts.
  function youtubeIn(text) {
    const words = String(text || '').match(/(?<![\w.\/:-])(?:https?:\/\/)?(?:[a-z0-9-]+\.)*(?:youtube\.com|youtu\.be)\/[^\s<>"']*/gi) || [];
    for (const word of words) {
      const video = youtubeVideo(word.replace(/[).,!?:;]+$/, '')); // a link at the end of a sentence
      if (video) return video;
    }
    return null;
  }

  // Where the player is loaded from once someone presses play: YouTube's privacy-enhanced host, which doesn't
  // set cookies until the video plays.
  function youtubeEmbedUrl({ id, start }) {
    const params = new URLSearchParams({ autoplay: '1', rel: '0' });
    if (start) params.set('start', String(start));
    return `https://www.youtube-nocookie.com/embed/${id}?${params}`;
  }

  Object.assign(exports, { youtubeIn, youtubeVideo, youtubeEmbedUrl });
})(typeof module !== 'undefined' ? module.exports : (window.ChatLinks = {}));
