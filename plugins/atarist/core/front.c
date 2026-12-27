// The libretro core hatariB as a few plain functions for index.html: everything the page needs is called st_...
// Sound, picture and keys are handed over through memory: st_run() makes one picture, st_audio() / st_video() say where it is.
#include <stdarg.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <emscripten.h>
#include "libretro.h"
#include "main.h"
#include "floppy.h"
#include "msa.h"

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
static int pads[4], mouse_x, mouse_y, mouse_b;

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
	case RETRO_ENVIRONMENT_SET_MESSAGE_EXT: printf("%s\n", ((struct retro_message_ext *)data)->msg); return true;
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
	case RETRO_DEVICE_MOUSE:
		if (port) return 0;
		if (id == RETRO_DEVICE_ID_MOUSE_X) { v = mouse_x; mouse_x = 0; return v; }
		if (id == RETRO_DEVICE_ID_MOUSE_Y) { v = mouse_y; mouse_y = 0; return v; }
		return id == RETRO_DEVICE_ID_MOUSE_LEFT ? mouse_b & 1 : id == RETRO_DEVICE_ID_MOUSE_RIGHT ? (mouse_b >> 1) & 1 : 0;
	}
	return 0;
}

EMSCRIPTEN_KEEPALIVE void st_option(const char *key, const char *value) {
	int i = 0;
	while (i < option_count && strcmp(options[i].key, key)) i++;
	if (i == OPTIONS) return;
	if (i == option_count) option_count++;
	snprintf(options[i].key, sizeof options[i].key, "%s", key);
	snprintf(options[i].value, sizeof options[i].value, "%s", value);
	options_new = 1;
}
EMSCRIPTEN_KEEPALIVE int st_start(int loud) {
	struct retro_system_av_info i;
	verbose = loud;
	retro_set_environment(environment);
	retro_set_video_refresh(video);
	retro_set_audio_sample(one_sample);
	retro_set_audio_sample_batch(samples);
	retro_set_input_poll(poll);
	retro_set_input_state(input);
	retro_init();
	return 1;
	(void)i;
}
/** the first disk (NULL = none); st_put(1, ...) may follow for the drive B */
EMSCRIPTEN_KEEPALIVE int st_load(const char *name, const void *data, int size) {
	struct retro_game_info g = { name, data, size, NULL };
	struct retro_system_av_info i;
	if (!retro_load_game(name ? &g : NULL)) return 0;
	retro_get_system_av_info(&i);
	av(&i);
	return name ? !disk.get_eject_state() : 1;
}
extern void core_auto_start(const char *path);
/** a program that the desktop starts by itself, "A:\\GAME.PRG"; before st_load */
EMSCRIPTEN_KEEPALIVE void st_auto(const char *path) { core_auto_start(path); }
extern void core_disk_drive_toggle(void);
extern bool core_disk_enable_b;
/** a disk into the drive 0 = A, 1 = B; each drive has its own place in the list of the core */
EMSCRIPTEN_KEEPALIVE int st_put(int drive, const char *name, const void *data, int size) {
	struct retro_game_info g = { name, data, size, NULL };
	int ok;
	while (disk.get_num_images() < 2) disk.add_image_index();
	if (drive) core_disk_drive_toggle();
	disk.set_eject_state(true);
	ok = disk.replace_image_index(drive, &g) && disk.set_image_index(drive) && disk.set_eject_state(false);
	if (drive) core_disk_drive_toggle();
	return ok;
}
/** the core keeps written disks to itself; only st_written() wants a file */
static int writing;
extern bool __real_core_disk_save(const char *, uint8_t *, unsigned int, bool);
bool __wrap_core_disk_save(const char *name, uint8_t *data, unsigned int size, bool owned) {
	FILE *f;
	bool ok;
	if (!writing) return __real_core_disk_save(name, data, size, owned);
	f = fopen(name, "wb");
	ok = f && fwrite(data, 1, size, f) == size;
	if (f) fclose(f);
	free(data);
	return ok;
}
/** what was written to the disk: 0 = nothing, 1 = the bytes are at st_disk(), 2 = the file /save/written.msa has it, -1 = cannot be a file of this kind */
EMSCRIPTEN_KEEPALIVE int st_written(void) {
	EMULATION_DRIVE *d = &EmulationDrives[0];
	if (!d->bDiskInserted || !d->bContentsChanged) return 0;
	if (d->ImageType == FLOPPY_IMAGE_TYPE_ST) return 1;
	if (d->ImageType == FLOPPY_IMAGE_TYPE_MSA) {
		int ok;
		writing = 1;
		ok = MSA_WriteDisk(0, "/save/written.msa", d->pBuffer, d->nImageBytes);
		writing = 0;
		return ok ? 2 : -1;
	}
	return -1;
}
EMSCRIPTEN_KEEPALIVE const uint8_t *st_disk(void) { return EmulationDrives[0].pBuffer; }
EMSCRIPTEN_KEEPALIVE int st_disk_size(void) { return EmulationDrives[0].nImageBytes; }
/** pictures since the program gave the last command to the disk controller: while it reads the page may go faster */
static int quiet = 1000;
extern void __real_FDC_DiskController_WriteWord(void);
void __wrap_FDC_DiskController_WriteWord(void) { quiet = 0; __real_FDC_DiskController_WriteWord(); }
EMSCRIPTEN_KEEPALIVE int st_quiet(void) { return quiet; }
EMSCRIPTEN_KEEPALIVE void st_run(void) { out.count = 0; quiet++; retro_run(); }
EMSCRIPTEN_KEEPALIVE void st_reset(void) { retro_reset(); }
EMSCRIPTEN_KEEPALIVE const void *st_video(void) { return out.data; }
EMSCRIPTEN_KEEPALIVE int st_width(void) { return out.w; }
EMSCRIPTEN_KEEPALIVE int st_height(void) { return out.h; }
EMSCRIPTEN_KEEPALIVE int st_pitch(void) { return out.pitch; }
EMSCRIPTEN_KEEPALIVE double st_fps(void) { return out.fps; }
EMSCRIPTEN_KEEPALIVE double st_aspect(void) { return out.aspect; }
EMSCRIPTEN_KEEPALIVE const int16_t *st_audio(void) { return sound; }
EMSCRIPTEN_KEEPALIVE int st_samples(void) { return out.count; }
EMSCRIPTEN_KEEPALIVE void st_key(int down, int key) { if (key > 0 && key < RETROK_LAST && held[key] != down) { held[key] = down; if (keyboard.callback) keyboard.callback(down, key, 0, 0); } }
EMSCRIPTEN_KEEPALIVE void st_pad(int port, int buttons) { pads[port & 3] = buttons; }
EMSCRIPTEN_KEEPALIVE void st_mouse(int x, int y, int buttons) { mouse_x += x; mouse_y += y; mouse_b = buttons; }
EMSCRIPTEN_KEEPALIVE int st_state_size(void) { return retro_serialize_size(); }
EMSCRIPTEN_KEEPALIVE int st_save(void *to, int size) { return retro_serialize(to, size); }
EMSCRIPTEN_KEEPALIVE int st_restore(const void *from, int size) { return retro_unserialize(from, size); }
#ifdef ST_DEBUG
#include "debugui.h"
extern uint8_t *STRam;
EMSCRIPTEN_KEEPALIVE uint8_t *st_ram(void) { return STRam; }
int st_watch;
EMSCRIPTEN_KEEPALIVE void st_trace(int on) { st_watch = on; }
/** a command for the debugger of Hatari, for example "d 0xe71c-0xe800" (built with ST_DEBUG=1 only) */
EMSCRIPTEN_KEEPALIVE void st_debug(const char *command) { DebugUI_ParseLine(command); fflush(stdout); fflush(stderr); }
extern uint32_t m68k_disasm_2(char *, int, uint32_t, uint16_t *, int, uint32_t *, int, uint32_t *, uint32_t *, uint32_t, int);
/** n commands from pc on */
EMSCRIPTEN_KEEPALIVE void st_dis(uint32_t pc, int n) { static char text[4000]; while (n--) { uint32_t next = pc; text[0] = 0; m68k_disasm_2(text, sizeof text, pc, NULL, 0, &next, 1, NULL, NULL, 0xffffffff, 0); printf("%s", text); if (next == pc) return; pc = next; } fflush(stdout); }
#endif
