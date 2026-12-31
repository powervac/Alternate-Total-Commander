// The libretro core Caprice32 as a few plain functions for index.html: everything the page needs is called cpc_...
// Sound, picture and keys are handed over through memory: cpc_run() makes one picture, cpc_audio() / cpc_video() say where it is.
#include <stdarg.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <emscripten.h>
#include "libretro.h"
#include "cap32.h"
#include "slots.h"

#define OPTIONS 40
#define SAMPLES 16384
static struct { char key[48], value[160]; } options[OPTIONS];
static int option_count, options_new, verbose;
static struct retro_core_option_v2_definition *defs;
static struct retro_disk_control_ext_callback disk;
static struct retro_keyboard_callback keyboard;
static struct { const void *data; int w, h, pitch, frames, count; double fps, aspect; } out;
static int16_t sound[SAMPLES * 2];
static uint8_t held[RETROK_LAST];
static int pads[4], fast;

static void RETRO_CALLCONV logger(enum retro_log_level level, const char *fmt, ...) {
	va_list a;
	if (!verbose && level < RETRO_LOG_WARN) return;
	va_start(a, fmt);
	vprintf(fmt, a);
	va_end(a);
}
static void av(const struct retro_system_av_info *i) { out.fps = i->timing.fps; out.aspect = i->geometry.aspect_ratio; }
static bool RETRO_CALLCONV environment(unsigned cmd, void *data) {
	switch (cmd) {
	case RETRO_ENVIRONMENT_GET_LOG_INTERFACE: ((struct retro_log_callback *)data)->log = logger; return true;
	case RETRO_ENVIRONMENT_SET_PIXEL_FORMAT: return *(const enum retro_pixel_format *)data == RETRO_PIXEL_FORMAT_XRGB8888;
	case RETRO_ENVIRONMENT_GET_SYSTEM_DIRECTORY: *(const char **)data = "/system"; return true;
	case RETRO_ENVIRONMENT_GET_SAVE_DIRECTORY: *(const char **)data = "/save"; return true;
	case RETRO_ENVIRONMENT_GET_CORE_OPTIONS_VERSION: *(unsigned *)data = 2; return true;
	case RETRO_ENVIRONMENT_SET_CORE_OPTIONS_V2: defs = ((struct retro_core_options_v2 *)data)->definitions; return true;
	case RETRO_ENVIRONMENT_GET_VARIABLE_UPDATE: *(bool *)data = options_new; options_new = 0; return true;
	case RETRO_ENVIRONMENT_GET_VARIABLE: {
		struct retro_variable *v = data;
		v->value = NULL;
		for (int i = 0; i < option_count; i++) if (!strcmp(options[i].key, v->key)) { v->value = options[i].value; return true; }
		for (struct retro_core_option_v2_definition *d = defs; d && d->key; d++) if (!strcmp(d->key, v->key)) { v->value = d->default_value; return v->value != NULL; }
		return false;
	}
	case RETRO_ENVIRONMENT_GET_DISK_CONTROL_INTERFACE_VERSION: *(unsigned *)data = 1; return true;
	case RETRO_ENVIRONMENT_SET_DISK_CONTROL_EXT_INTERFACE: disk = *(struct retro_disk_control_ext_callback *)data; return true;
	case RETRO_ENVIRONMENT_SET_KEYBOARD_CALLBACK: keyboard = *(struct retro_keyboard_callback *)data; return true;
	case RETRO_ENVIRONMENT_SET_SYSTEM_AV_INFO: av(data); return true;
	case RETRO_ENVIRONMENT_SET_GEOMETRY: out.aspect = ((struct retro_game_geometry *)data)->aspect_ratio; return true;
	case RETRO_ENVIRONMENT_SET_MESSAGE: printf("%s\n", ((struct retro_message *)data)->msg); return true;
	case RETRO_ENVIRONMENT_GET_FASTFORWARDING: *(bool *)data = fast; return true; // a loader reads the tape: the core asks for more speed
	case RETRO_ENVIRONMENT_SET_FASTFORWARDING_OVERRIDE: if (data) fast = ((struct retro_fastforwarding_override *)data)->fastforward; return true;
	case RETRO_ENVIRONMENT_SET_SUPPORT_NO_GAME: return true;
	}
	return false;
}
static void RETRO_CALLCONV video(const void *data, unsigned w, unsigned h, size_t pitch) { if (data) { out.data = data; out.w = w; out.h = h; out.pitch = pitch; out.frames++; } }
static void RETRO_CALLCONV one_sample(int16_t l, int16_t r) { (void)l; (void)r; }
static size_t RETRO_CALLCONV samples(const int16_t *data, size_t n) {
	size_t room = SAMPLES - out.count, take = n < room ? n : room;
	memcpy(sound + out.count * 2, data, take * 4);
	out.count += take;
	return n;
}
static void RETRO_CALLCONV poll(void) {}
static int16_t RETRO_CALLCONV input(unsigned port, unsigned device, unsigned index, unsigned id) {
	int v;
	(void)index;
	switch (device & RETRO_DEVICE_MASK) {
	case RETRO_DEVICE_KEYBOARD: return id < RETROK_LAST && held[id];
	case RETRO_DEVICE_JOYPAD: return port < 4 && id < 16 ? (pads[port] >> id) & 1 : 0;
	}
	return 0;
}

EMSCRIPTEN_KEEPALIVE void cpc_option(const char *key, const char *value) {
	int i = 0;
	while (i < option_count && strcmp(options[i].key, key)) i++;
	if (i == OPTIONS) return;
	if (i == option_count) option_count++;
	snprintf(options[i].key, sizeof options[i].key, "%s", key);
	snprintf(options[i].value, sizeof options[i].value, "%s", value);
	options_new = 1;
}
/** file = the game in the memory file system, "" = the computer without one */
EMSCRIPTEN_KEEPALIVE int cpc_start(const char *file, int loud) {
	struct retro_game_info g = { file, NULL, 0, NULL };
	struct retro_system_av_info i;
	verbose = loud;
	retro_set_environment(environment);
	retro_set_video_refresh(video);
	retro_set_audio_sample(one_sample);
	retro_set_audio_sample_batch(samples);
	retro_set_input_poll(poll);
	retro_set_input_state(input);
	retro_init();
	if (!retro_load_game(&g)) return 0;
	for (int p = 0; p < 2; p++) retro_set_controller_port_device(p, RETRO_DEVICE_JOYPAD);
	retro_get_system_av_info(&i);
	av(&i);
	return 1;
}
extern t_CPC CPC;
extern t_FDC FDC;
extern t_drive driveA, driveB;
extern int attach_disk(char *, int);
extern int detach_disk(int);
/** a disk into the drive 0 = A, 1 = B. What was written to the old one is asked for before (cpc_write), so nothing of it stays */
EMSCRIPTEN_KEEPALIVE int cpc_put(int drive, char *file) {
	if (!drive) driveA.altered = 0;
	detach_disk(drive);
	return !attach_disk(file, drive);
}
EMSCRIPTEN_KEEPALIVE int cpc_has_disk(void) { return driveA.tracks != 0; }
EMSCRIPTEN_KEEPALIVE int cpc_altered(void) { return driveA.altered != 0; }
/** the disk in the drive A as a file */
EMSCRIPTEN_KEEPALIVE int cpc_write(char *file) { return !dsk_save(file, &driveA, 'A'); }

// the tape: its position is not part of a snapshot
extern uint8_t *pbTapeImage, *pbTapeImageEnd, *pbTapeBlock;
extern int Tape_GetNextBlock(void);
extern void Tape_Rewind(void);
EMSCRIPTEN_KEEPALIVE int cpc_tape(void) { return pbTapeImage ? pbTapeBlock - pbTapeImage : -1; }
EMSCRIPTEN_KEEPALIVE int cpc_tape_playing(void) { return CPC.tape_play_button != 0; }
/** to the start of the block at this place, and the button PLAY */
EMSCRIPTEN_KEEPALIVE void cpc_tape_to(int at, int play) {
	if (!pbTapeImage) return;
	Tape_Rewind();
	if (at > 0 && pbTapeImage + at < pbTapeImageEnd) { pbTapeBlock = pbTapeImage + at; Tape_GetNextBlock(); }
	if (play) play_tape();
}
EMSCRIPTEN_KEEPALIVE int cpc_put_tape(char *file) { int bad = tape_insert(file); if (!bad) { Tape_Rewind(); play_tape(); } return !bad; }

/** does the program wait for a disk or a tape? then the page may go faster */
static int quiet = 1000;
EMSCRIPTEN_KEEPALIVE int cpc_loading(void) { return fast || quiet < 25; }
EMSCRIPTEN_KEEPALIVE void cpc_run(void) {
	out.count = 0;
	retro_run();
	if (FDC.motor && (FDC.phase || FDC.led)) quiet = 0; else quiet++;
}
EMSCRIPTEN_KEEPALIVE void cpc_reset(void) { retro_reset(); }
EMSCRIPTEN_KEEPALIVE const void *cpc_video(void) { return out.data; }
EMSCRIPTEN_KEEPALIVE int cpc_width(void) { return out.w; }
EMSCRIPTEN_KEEPALIVE int cpc_height(void) { return out.h; }
EMSCRIPTEN_KEEPALIVE int cpc_pitch(void) { return out.pitch; }
EMSCRIPTEN_KEEPALIVE double cpc_fps(void) { return out.fps; }
EMSCRIPTEN_KEEPALIVE const int16_t *cpc_audio(void) { return sound; }
EMSCRIPTEN_KEEPALIVE int cpc_samples(void) { return out.count; }
EMSCRIPTEN_KEEPALIVE void cpc_key(int down, int key) { if (key > 0 && key < RETROK_LAST && held[key] != down) { held[key] = down; if (keyboard.callback) keyboard.callback(down, key, 0, 0); } }
EMSCRIPTEN_KEEPALIVE void cpc_pad(int port, int buttons) { pads[port & 3] = buttons; }
EMSCRIPTEN_KEEPALIVE int cpc_state_size(void) { return retro_serialize_size(); }
EMSCRIPTEN_KEEPALIVE int cpc_save(void *to, int size) { return retro_serialize(to, size); }
EMSCRIPTEN_KEEPALIVE int cpc_restore(const void *from, int size) { return retro_unserialize(from, size); }
