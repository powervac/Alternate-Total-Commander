'use strict';
// Made-up faces for the tests of People: a print of a person is a direction of its own with a little noise. No pictures of real people.
const DIM = 128;
let seed = 7;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
const unit = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
/** the direction of a person; near: [another one, how near 0..1] */
function person(near) {
  let v = unit(Array.from({ length: DIM }, rnd));
  if (near) { const d = v.reduce((s, x, i) => s + x * near[0][i], 0); v = unit(v.map((x, i) => x - d * near[0][i])); }
  return near ? unit(v.map((x, i) => x * Math.sqrt(1 - near[1] ** 2) + near[0][i] * near[1])) : v;
}
// the smallest picture that is a JPEG (one grey dot)
const JPG = Buffer.from('/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/9oACAEBAAA/APn+v//Z', 'base64');
const face = (who, o = {}) => ({ print: unit(who.map((x) => x + rnd() * (o.noise || 0.08))), jpg: JPG, size: 120, sharp: 200, side: 0.1, score: 0.95, ...o });
module.exports = { person, face, JPG };
