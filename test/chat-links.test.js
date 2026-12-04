// YouTube links in chat: which links get a player, and the address it loads. Run with: node --test
const test = require('node:test');
const assert = require('node:assert');
const { youtubeIn, youtubeEmbedUrl } = require('../public/chatLinks.js');

test('the usual YouTube link forms are found, with or without https and a start time', () => {
  const id = 'dQw4w9WgXcQ';
  for (const [text, start] of [
    [`https://www.youtube.com/watch?v=${id}`, 0],
    [`look at this https://youtube.com/watch?feature=share&v=${id}&t=90 haha`, 90],
    [`https://m.youtube.com/watch?v=${id}&t=1m30s`, 90],
    [`https://youtu.be/${id}?t=1h2m3s`, 3723],
    [`youtu.be/${id}`, 0],
    [`www.youtube.com/shorts/${id}`, 0],
    [`https://www.youtube.com/embed/${id}?start=42`, 42],
    [`https://www.youtube.com/live/${id}`, 0],
    [`https://music.youtube.com/watch?v=${id}`, 0],
    [`(see https://youtu.be/${id}).`, 0],
    [`HTTPS://WWW.YOUTUBE.COM/watch?v=${id}`, 0],
  ]) assert.deepStrictEqual(youtubeIn(text), { id, start }, text);
});

test('the first video in a message is the one shown', () => {
  assert.deepStrictEqual(youtubeIn('https://youtu.be/aaaaaaaaaaa and https://youtu.be/bbbbbbbbbbb'), { id: 'aaaaaaaaaaa', start: 0 });
  assert.deepStrictEqual(youtubeIn('https://youtube.com/channel/x then https://youtu.be/bbbbbbbbbbb'), { id: 'bbbbbbbbbbb', start: 0 });
});

test('anything that is not a YouTube video link is left as text', () => {
  for (const text of [
    'hello', '', null, 'youtube is great', 'https://www.youtube.com/', 'https://www.youtube.com/@somechannel',
    'https://www.youtube.com/playlist?list=PL123', 'https://youtu.be/short', 'https://youtu.be/waytoolongid123',
    'https://www.youtube.com/watch?v=bad"id<x>aa', 'https://notyoutube.com/watch?v=dQw4w9WgXcQ',
    'https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ', 'https://evil.example/youtube.com/watch?v=dQw4w9WgXcQ',
    'javascript://youtube.com/watch?v=dQw4w9WgXcQ',
  ]) assert.strictEqual(youtubeIn(text), null, String(text));
});

test('odd start times start from the beginning', () => {
  for (const t of ['abc', '-5', '0', '99999999', '1x']) assert.strictEqual(youtubeIn(`https://youtu.be/dQw4w9WgXcQ?t=${t}`).start, 0, t);
});

test('the player always loads from youtube-nocookie.com, built from the id and start time alone', () => {
  assert.strictEqual(youtubeEmbedUrl({ id: 'dQw4w9WgXcQ', start: 0 }), 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1&rel=0');
  assert.strictEqual(youtubeEmbedUrl({ id: 'dQw4w9WgXcQ', start: 90 }), 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1&rel=0&start=90');
  const sneaky = youtubeIn('https://www.youtube.com/watch?v=dQw4w9WgXcQ&autoplay=0&origin=https://evil.example');
  assert.strictEqual(youtubeEmbedUrl(sneaky), 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1&rel=0');
});
