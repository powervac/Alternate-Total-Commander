/* The smallest frontend for the libretro core of Atari800 (GPL-2.0): one call per frame, the page (../index.html) draws, plays and gives the keys. */
#include <stdarg.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <emscripten.h>
#include "libretro.h"

static struct { char key[48], value[48]; } set[16]; /* options of the page */
static int nset, changed;
extern int CASSETTE_readable; /* a tape is in, its motor runs and it is not at its end */
extern int SIO_last_op_time; /* frames that the light of the disk drive still burns */
unsigned CASSETTE_GetSize(void), CASSETTE_GetPosition(void);
static struct retro_core_option_v2_definition *defs;
static uint8_t keys[512];
static uint16_t pads[4];
static int16_t sound[2 * 8192];
static int nsound, width, height;
static double fps = 60;
static uint32_t picture[400 * 300];

static void logline(enum retro_log_level level, const char *fmt, ...) {
  va_list ap;
  if (level < RETRO_LOG_WARN) return;
  va_start(ap, fmt); vprintf(fmt, ap); va_end(ap);
}
static bool environ_(unsigned cmd, void *data) {
  switch (cmd) {
    case RETRO_ENVIRONMENT_GET_LOG_INTERFACE: ((struct retro_log_callback *)data)->log = logline; return true;
    case RETRO_ENVIRONMENT_GET_SYSTEM_DIRECTORY:
    case RETRO_ENVIRONMENT_GET_CONTENT_DIRECTORY:
    case RETRO_ENVIRONMENT_GET_SAVE_DIRECTORY: *(const char **)data = "/system"; return true;
    case RETRO_ENVIRONMENT_SET_PIXEL_FORMAT: return *(enum retro_pixel_format *)data == RETRO_PIXEL_FORMAT_RGB565;
    case RETRO_ENVIRONMENT_GET_CORE_OPTIONS_VERSION: *(unsigned *)data = 2; return true;
    case RETRO_ENVIRONMENT_SET_CORE_OPTIONS_V2: defs = ((struct retro_core_options_v2 *)data)->definitions; return true;
    case RETRO_ENVIRONMENT_SET_CORE_OPTIONS_V2_INTL: defs = ((struct retro_core_options_v2_intl *)data)->us->definitions; return true;
    case RETRO_ENVIRONMENT_GET_VARIABLE: {
      struct retro_variable *v = data;
      struct retro_core_option_v2_definition *d;
      for (int i = 0; i < nset; i++) if (!strcmp(set[i].key, v->key)) { v->value = set[i].value; return true; }
      for (d = defs; d && d->key; d++) if (!strcmp(d->key, v->key)) { v->value = d->default_value ? d->default_value : d->values[0].value; return true; }
      v->value = NULL;
      return false;
    }
    case RETRO_ENVIRONMENT_GET_VARIABLE_UPDATE: *(bool *)data = changed; changed = 0; return true;
    case RETRO_ENVIRONMENT_SET_SYSTEM_AV_INFO: fps = ((struct retro_system_av_info *)data)->timing.fps; return true;
    case RETRO_ENVIRONMENT_SET_MESSAGE: printf("%s\n", ((struct retro_message *)data)->msg); return true;
    default: return false;
  }
}
static void video(const void *data, unsigned w, unsigned h, size_t pitch) {
  if (!data || w > 400 || h > 300) return;
  width = w; height = h;
  for (unsigned y = 0; y < h; y++) {
    const uint16_t *p = (const uint16_t *)((const uint8_t *)data + y * pitch);
    for (unsigned x = 0; x < w; x++) {
      uint32_t c = p[x], r = c >> 11, g = c >> 5 & 63, b = c & 31;
      picture[y * w + x] = 0xFF000000u | (b << 3 | b >> 2) << 16 | (g << 2 | g >> 4) << 8 | (r << 3 | r >> 2);
    }
  }
}
static size_t batch(const int16_t *d, size_t n) {
  size_t room = sizeof sound / 4 - nsound;
  if (n < room) room = n;
  memcpy(sound + 2 * nsound, d, room * 4);
  nsound += room;
  return n;
}
static void one(int16_t l, int16_t r) { int16_t b[2] = { l, r }; batch(b, 1); }
static void poll(void) {}
static int16_t input(unsigned port, unsigned device, unsigned index, unsigned id) {
  device &= RETRO_DEVICE_MASK;
  if (device == RETRO_DEVICE_KEYBOARD) return id < sizeof keys && keys[id];
  if (device != RETRO_DEVICE_JOYPAD || port > 3) return 0;
  return id == RETRO_DEVICE_ID_JOYPAD_MASK ? (int16_t)pads[port] : id < 16 && pads[port] >> id & 1;
}

EMSCRIPTEN_KEEPALIVE void a8_option(const char *key, const char *value) {
  int i;
  for (i = 0; i < nset && strcmp(set[i].key, key); i++);
  if (i == 16) return;
  if (i == nset) nset++;
  snprintf(set[i].key, sizeof set[0].key, "%s", key);
  snprintf(set[i].value, sizeof set[0].value, "%s", value);
  changed = 1;
}
/* "" = the computer without a disk */
EMSCRIPTEN_KEEPALIVE int a8_start(const char *path) {
  struct retro_game_info g = { path, NULL, 0, NULL };
  struct retro_system_av_info av;
  retro_set_environment(environ_);
  retro_set_video_refresh(video); retro_set_audio_sample(one); retro_set_audio_sample_batch(batch);
  retro_set_input_poll(poll); retro_set_input_state(input);
  retro_init();
  if (!retro_load_game(*path ? &g : NULL)) return 0;
  retro_get_system_av_info(&av);
  fps = av.timing.fps;
  return 1;
}
EMSCRIPTEN_KEEPALIVE void a8_key(int k, int down) { if (k > 0 && k < (int)sizeof keys) keys[k] = down; }
EMSCRIPTEN_KEEPALIVE void a8_pad(int port, int bits) { if (port >= 0 && port < 4) pads[port] = bits; }
/* one picture; the sound of it lies in a8_sound(): the result is the number of samples (stereo, 44100 Hz) */
EMSCRIPTEN_KEEPALIVE int a8_frame(void) { nsound = 0; retro_run(); return nsound; }
EMSCRIPTEN_KEEPALIVE int16_t *a8_sound(void) { return sound; }
EMSCRIPTEN_KEEPALIVE uint32_t *a8_picture(void) { return picture; }
EMSCRIPTEN_KEEPALIVE int a8_width(void) { return width; }
EMSCRIPTEN_KEEPALIVE int a8_height(void) { return height; }
/* a program is being read: 1 to 100 = from a cassette, how much of the tape has passed; -1 = from a disk; 0 = no */
EMSCRIPTEN_KEEPALIVE int a8_loading(void) { unsigned n = CASSETTE_GetSize(); return CASSETTE_readable ? 1 + (n ? CASSETTE_GetPosition() * 99 / n : 0) : SIO_last_op_time > 0 ? -1 : 0; }
EMSCRIPTEN_KEEPALIVE double a8_fps(void) { return fps; }
/* the state of the whole computer. a8_save() -> its size, 0 = it did not work; it lies in a8_state(). a8_room() makes a place there for a8_load() */
static uint8_t *state;
static int nstate;
EMSCRIPTEN_KEEPALIVE uint8_t *a8_state(void) { return state; }
EMSCRIPTEN_KEEPALIVE int a8_room(int n) { free(state); state = calloc(n, 1); nstate = state ? n : 0; return nstate; }
EMSCRIPTEN_KEEPALIVE int a8_save(void) { int n = (int)retro_serialize_size(); return n > 0 && a8_room(n) && retro_serialize(state, n) ? n : 0; }
EMSCRIPTEN_KEEPALIVE int a8_load(void) { return nstate && retro_unserialize(state, nstate); }
