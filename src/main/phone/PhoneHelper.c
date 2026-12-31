// The helper for phones, tablets and cameras on a USB cable (MTP) on a Mac, see ../phone.js. macOS has nothing for MTP, so this program speaks it
// itself, through the USB interfaces of IOKit; no driver and no rights of an administrator are needed. tools/make-shellmenu.js compiles it.
// The same lines as those of the helper of Windows (PhoneHelper.cs): the program writes one JSON object per line ({ n, op, ... }), the helper answers
// { n, ok, ... } or { n, error, code } and, while a file is copied, { n, got: bytes }. { op: "cancel", target: n } stops the copy n.
// The helper ends when the program closes its input. COMMANDER_MTP_PLAIN=1: only the oldest commands of MTP, as with a simple device (for trying them).
#include <CoreFoundation/CoreFoundation.h>
#include <IOKit/IOCFPlugIn.h>
#include <IOKit/IOKitLib.h>
#include <IOKit/usb/IOUSBLib.h>
#include <errno.h>
#include <pthread.h>
#include <signal.h>
#include <stdarg.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <time.h>
#include <unistd.h>

#define GONE "The phone does not answer. Unlock it, choose \"File transfer\" for USB on it and check the cable."
#define BUSY "Another program uses the phone (MacDroid, OpenMTP, Android File Transfer, Image Capture). Close it and try again."
#define CHUNK (1u << 20)  // one transfer over USB; a multiple of the size of a packet
#define PART (4u << 20)   // one question for a part of a file
#define FRESH 10          // seconds: how long a list of a folder is good enough for the next file that is copied into it
#define ROOT 0xFFFFFFFFu
#define UNKNOWN 0xFFFFFFFFu // a size that does not fit in 32 bits

enum { OK = 0x2001, SESSION_OPEN = 0x201E, STORE_FULL = 0x200C, INVALID_HANDLE = 0x2009, READ_ONLY = 0x200E, DENIED = 0x200F, PROTECTED = 0x200D };
enum { DEVICE_INFO = 0x1001, OPEN_SESSION, CLOSE_SESSION, STORAGE_IDS, STORAGE_INFO, OBJECT_HANDLES = 0x1007, OBJECT_INFO, GET_OBJECT, DELETE_OBJECT = 0x100B,
  SEND_INFO, SEND_OBJECT, PARTIAL64 = 0x95C1, GET_PROP = 0x9803, SET_PROP, PROP_LIST };
enum { P_FORMAT = 0xDC02, P_SIZE = 0xDC04, P_FILENAME = 0xDC07, P_MODIFIED = 0xDC09, FOLDER = 0x3001 };

typedef IOUSBInterfaceInterface500 Usb;
typedef struct { uint8_t *p; size_t n, room; } Buf;
typedef struct { char *path, *name; uint32_t hash, id, storage; bool dir; int64_t size, time; } Item; // path: as the program knows it
typedef struct { char *path; time_t at; } Listed;
typedef struct {
  char *id; Usb **usb; uint8_t in, out; uint16_t packet; uint32_t tid;
  bool partial, proplist, setprop;
  Item *items; size_t count, room;
  Listed *listed; size_t nlisted;
} Phone;
typedef struct { int n; char *op, *device, *path, *name, *file; bool overwrite; int target; } Job;

// ------------------------------------------------------------------ small things
static char errCode[32], errText[2048];
static bool gone; // the last error: the connection is of no use any more

__attribute__((format(printf, 2, 3))) static int fail(const char *code, const char *fmt, ...) {
  va_list a;
  va_start(a, fmt);
  char t[sizeof errText];
  vsnprintf(t, sizeof t, fmt, a);
  va_end(a);
  memcpy(errText, t, sizeof t);
  snprintf(errCode, sizeof errCode, "%s", code);
  gone = !strcmp(code, "EGONE");
  return -1;
}
static int lost(void) { return fail("EGONE", GONE); }

static void *must(void *p) { if (!p) { fputs("out of memory\n", stderr); _exit(1); } return p; }
static char *copyOf(const char *s) { return must(strdup(s ? s : "")); }
__attribute__((format(printf, 1, 2))) static char *text(const char *fmt, ...) {
  va_list a;
  va_start(a, fmt);
  char *s = NULL;
  if (vasprintf(&s, fmt, a) < 0) s = NULL;
  va_end(a);
  return must(s);
}

static void need(Buf *b, size_t more) {
  if (b->n + more <= b->room) return;
  b->room = (b->n + more) * 3 / 2 + 64;
  b->p = must(realloc(b->p, b->room));
}
static void put(Buf *b, const void *p, size_t n) { if (!n) return; need(b, n); memcpy(b->p + b->n, p, n); b->n += n; }
static void puts_(Buf *b, const char *s) { put(b, s, strlen(s)); }
static void put16(Buf *b, uint16_t v) { put(b, &v, 2); } // (MTP and both kinds of Mac put the low byte first)
static void put32(Buf *b, uint32_t v) { put(b, &v, 4); }

static size_t putUtf8(char *o, uint32_t c) {
  if (c < 0x80) { o[0] = (char)c; return 1; }
  if (c < 0x800) { o[0] = (char)(0xC0 | c >> 6); o[1] = (char)(0x80 | (c & 63)); return 2; }
  if (c < 0x10000) { o[0] = (char)(0xE0 | c >> 12); o[1] = (char)(0x80 | (c >> 6 & 63)); o[2] = (char)(0x80 | (c & 63)); return 3; }
  o[0] = (char)(0xF0 | c >> 18); o[1] = (char)(0x80 | (c >> 12 & 63)); o[2] = (char)(0x80 | (c >> 6 & 63)); o[3] = (char)(0x80 | (c & 63));
  return 4;
}

/// a string of MTP: the number of characters with the zero at the end, then UTF-16. false: too long
static bool putString(Buf *b, const char *s) {
  CFStringRef c = CFStringCreateWithCString(NULL, s, kCFStringEncodingUTF8);
  if (!c) return false;
  CFIndex n = CFStringGetLength(c);
  UniChar u[256];
  bool good = n <= 254;
  if (good) {
    uint8_t len = n ? (uint8_t)(n + 1) : 0;
    CFStringGetCharacters(c, CFRangeMake(0, n), u);
    u[n] = 0;
    put(b, &len, 1);
    put(b, u, len * 2u);
  }
  CFRelease(c);
  return good;
}

/// reads the answers of the phone; bad: it was shorter than it should be
typedef struct { const uint8_t *p; size_t n, at; bool bad; } Reader;
static uint64_t num(Reader *r, int size) {
  uint64_t v = 0;
  if (r->n - r->at < (size_t)size) { r->bad = true; r->at = r->n; return 0; }
  memcpy(&v, r->p + r->at, (size_t)size);
  r->at += (size_t)size;
  return v;
}
static void skip(Reader *r, uint64_t n) { if (r->n - r->at < n) { r->bad = true; r->at = r->n; } else r->at += n; }
static char *str(Reader *r) {
  int n = (int)num(r, 1);
  char *s = must(malloc((size_t)n * 3 + 1)), *o = s;
  bool end = false;
  for (int i = 0; i < n; i++) {
    uint32_t c = (uint32_t)num(r, 2);
    if (!c) end = true;
    if (end) continue;
    if (c >= 0xD800 && c < 0xDC00 && i + 1 < n && r->n - r->at >= 2) {
      uint16_t low;
      memcpy(&low, r->p + r->at, 2);
      if (low >= 0xDC00 && low < 0xE000) { r->at += 2; i++; c = 0x10000 + ((c - 0xD800) << 10) + (low - 0xDC00u); }
    }
    if (c >= 0xD800 && c < 0xE000) c = 0xFFFD;
    o += putUtf8(o, c);
  }
  *o = 0;
  return s;
}

/// the letters of a name may be composed or not (the disks of a Mac keep both): the form that phones use
static char *composed(const char *s) {
  CFMutableStringRef m = CFStringCreateMutable(NULL, 0);
  CFStringRef c = CFStringCreateWithCString(NULL, s, kCFStringEncodingUTF8);
  char *out = NULL;
  if (c) {
    CFStringAppend(m, c);
    CFStringNormalize(m, kCFStringNormalizationFormC);
    CFIndex room = CFStringGetMaximumSizeForEncoding(CFStringGetLength(m), kCFStringEncodingUTF8) + 1;
    out = must(malloc((size_t)room));
    if (!CFStringGetCString(m, out, room, kCFStringEncodingUTF8)) { free(out); out = NULL; }
    CFRelease(c);
  }
  CFRelease(m);
  return out ? out : copyOf(s);
}

/// "20261231T235959", maybe with ".0" and a time zone; without one it is the local time
static int64_t date(const char *s) {
  struct tm t = { .tm_isdst = -1 };
  if (sscanf(s, "%4d%2d%2dT%2d%2d%2d", &t.tm_year, &t.tm_mon, &t.tm_mday, &t.tm_hour, &t.tm_min, &t.tm_sec) != 6) return 0;
  t.tm_year -= 1900;
  t.tm_mon--;
  const char *z = s + 15;
  if (*z == '.') for (z++; *z >= '0' && *z <= '9'; z++) {}
  int h = 0, m = 0;
  time_t v;
  if (*z == 'Z') v = timegm(&t);
  else if ((*z == '+' || *z == '-') && sscanf(z + 1, "%2d%2d", &h, &m) >= 1) v = timegm(&t) - (*z == '-' ? -1 : 1) * (h * 3600 + m * 60);
  else v = mktime(&t);
  return v <= 0 ? 0 : (int64_t)v * 1000;
}

// ------------------------------------------------------------------ the lines of the program
static pthread_mutex_t lock = PTHREAD_MUTEX_INITIALIZER;
static pthread_cond_t wake = PTHREAD_COND_INITIALIZER;
static struct Node { Job job; struct Node *next; } *first, *last;
static int cancelled[64], ncancelled;
static bool closing;

static bool stopped(int n) {
  pthread_mutex_lock(&lock);
  bool yes = closing;
  for (int i = 0; i < 64; i++) if (n && cancelled[i] == n) yes = true;
  pthread_mutex_unlock(&lock);
  return yes;
}

static void say(Buf *b) {
  puts_(b, "\n");
  for (size_t at = 0; at < b->n;) {
    ssize_t w = write(STDOUT_FILENO, b->p + at, b->n - at);
    if (w < 0 && errno == EINTR) continue;
    if (w <= 0) break;
    at += (size_t)w;
  }
  b->n = 0;
}
__attribute__((format(printf, 2, 3))) static void add(Buf *b, const char *fmt, ...) {
  char t[128];
  va_list a;
  va_start(a, fmt);
  vsnprintf(t, sizeof t, fmt, a);
  va_end(a);
  puts_(b, t);
}
static void addText(Buf *b, const char *s) {
  puts_(b, "\"");
  for (; *s; s++) {
    if (*s == '"' || *s == '\\') { put(b, "\\", 1); put(b, s, 1); }
    else if ((unsigned char)*s < 32) add(b, "\\u%04x", *s);
    else put(b, s, 1);
  }
  puts_(b, "\"");
}

static const char *space(const char *s) { while (*s == ' ' || *s == '\t' || *s == '\r' || *s == '\n') s++; return s; }
static int hex4(const char *s) {
  int v = 0;
  for (int i = 0; i < 4; i++) {
    char c = s[i];
    int d = c >= '0' && c <= '9' ? c - '0' : c >= 'a' && c <= 'f' ? c - 'a' + 10 : c >= 'A' && c <= 'F' ? c - 'A' + 10 : -1;
    if (d < 0) return -1;
    v = v * 16 + d;
  }
  return v;
}
/// a JSON string at *s -> its text (to be freed) or NULL
static char *readText(const char **s) {
  if (**s != '"') return NULL;
  const char *p = *s + 1;
  char *out = must(malloc(strlen(p) + 1)), *o = out;
  while (*p && *p != '"') {
    if (*p != '\\') { *o++ = *p++; continue; }
    p++;
    if (*p == 'u') {
      int c = hex4(p + 1);
      if (c < 0) break;
      p += 5;
      uint32_t u = (uint32_t)c;
      if (c >= 0xD800 && c < 0xDC00 && p[0] == '\\' && p[1] == 'u') {
        int low = hex4(p + 2);
        if (low >= 0xDC00 && low < 0xE000) { u = 0x10000 + ((u - 0xD800) << 10) + ((uint32_t)low - 0xDC00); p += 6; }
      }
      if (u) o += putUtf8(o, u);
      continue;
    }
    static const char from[] = "bfnrt", to[] = "\b\f\n\r\t";
    const char *k = *p ? strchr(from, *p) : NULL;
    if (!*p) break;
    *o++ = k ? to[k - from] : *p;
    p++;
  }
  if (*p != '"') { free(out); return NULL; }
  *o = 0;
  *s = p + 1;
  return out;
}

static void freeJob(Job *j) { free(j->op); free(j->device); free(j->path); free(j->name); free(j->file); memset(j, 0, sizeof *j); }

/// one line: a flat object with texts, numbers, true and false
static bool readJob(const char *s, Job *j) {
  memset(j, 0, sizeof *j);
  s = space(s);
  if (*s++ != '{') return false;
  for (s = space(s); *s == '"'; s = space(s)) {
    char *key = readText(&s);
    if (!key) break;
    s = space(s);
    if (*s != ':') { free(key); break; }
    s = space(s + 1);
    char **t = !strcmp(key, "op") ? &j->op : !strcmp(key, "device") ? &j->device : !strcmp(key, "path") ? &j->path
      : !strcmp(key, "name") ? &j->name : !strcmp(key, "file") ? &j->file : NULL;
    if (*s == '"') {
      char *v = readText(&s);
      if (v && t) { free(*t); *t = v; } else free(v);
      if (!v) { free(key); break; }
    } else {
      int v = !strncmp(s, "true", 4) ? 1 : atoi(s);
      if (!strcmp(key, "n")) j->n = v; else if (!strcmp(key, "target")) j->target = v; else if (!strcmp(key, "overwrite")) j->overwrite = v != 0;
      while (*s && *s != ',' && *s != '}') s++;
    }
    free(key);
    s = space(s);
    if (*s == ',') s++;
  }
  if (*s == '}' && j->n && j->op) {
    char **all[] = { &j->device, &j->path, &j->name, &j->file };
    for (int i = 0; i < 4; i++) if (!*all[i]) *all[i] = copyOf("");
    return true;
  }
  freeJob(j);
  return false;
}

// ------------------------------------------------------------------ progress of a copy
static struct { int n; uint64_t sent; struct timespec at; } progress;
static void tell(void) {
  if (!progress.sent) return;
  Buf b = { 0 };
  add(&b, "{\"n\":%d,\"got\":%llu}", progress.n, (unsigned long long)progress.sent);
  say(&b);
  free(b.p);
  progress.sent = 0;
}
static void moved(uint64_t bytes) {
  struct timespec now;
  clock_gettime(CLOCK_MONOTONIC, &now);
  progress.sent += bytes;
  if ((now.tv_sec - progress.at.tv_sec) * 1000 + (now.tv_nsec - progress.at.tv_nsec) / 1000000 < 100) return;
  progress.at = now;
  tell();
}

// ------------------------------------------------------------------ USB
static int number(io_service_t s, CFStringRef key) {
  int v = -1;
  CFTypeRef x = IORegistryEntrySearchCFProperty(s, kIOServicePlane, key, NULL, kIORegistryIterateRecursively | kIORegistryIterateParents);
  if (x && CFGetTypeID(x) == CFNumberGetTypeID()) CFNumberGetValue(x, kCFNumberIntType, &v);
  if (x) CFRelease(x);
  return v;
}
static char *words(io_service_t s, CFStringRef key, bool parents) {
  char t[512] = "";
  CFTypeRef x = parents ? IORegistryEntrySearchCFProperty(s, kIOServicePlane, key, NULL, kIORegistryIterateRecursively | kIORegistryIterateParents)
    : IORegistryEntryCreateCFProperty(s, key, NULL, 0);
  if (x && CFGetTypeID(x) == CFStringGetTypeID() && !CFStringGetCString(x, t, sizeof t, kCFStringEncodingUTF8)) t[0] = 0;
  if (x) CFRelease(x);
  return copyOf(t);
}

/// the next interface that speaks MTP, with its number for the program and its name
static io_service_t nextPhone(io_iterator_t it, char **id, char **name) {
  io_service_t s;
  while ((s = IOIteratorNext(it))) {
    int vendor = number(s, CFSTR("idVendor"));
    char *what = words(s, CFSTR("kUSBString"), false);
    // MTP has no class of its own: "still image", or one of the maker with the name MTP. An iPhone gives only its pictures, and to macOS itself
    bool image = number(s, CFSTR("bInterfaceClass")) == 6 && number(s, CFSTR("bInterfaceSubClass")) == 1 && number(s, CFSTR("bInterfaceProtocol")) == 1;
    bool yes = vendor != 0x05AC && (image || strcasestr(what, "MTP"));
    free(what);
    if (yes) {
      char *serial = words(s, CFSTR("USB Serial Number"), true);
      if (!*serial) { free(serial); serial = text("at-%x", (unsigned)number(s, CFSTR("locationID"))); }
      *id = text("usb:%04x:%04x:%s", (unsigned)vendor, (unsigned)number(s, CFSTR("idProduct")), serial);
      free(serial);
      *name = words(s, CFSTR("USB Product Name"), true);
      if (!**name) { free(*name); *name = copyOf("Phone"); }
      return s;
    }
    IOObjectRelease(s);
  }
  return 0;
}

static io_iterator_t interfaces(void) {
  io_iterator_t it = 0;
  return IOServiceGetMatchingServices(MACH_PORT_NULL, IOServiceMatching("IOUSBHostInterface"), &it) ? 0 : it;
}

static void devices(Buf *b) {
  io_iterator_t it = interfaces();
  char *id, *name, comma = 0;
  puts_(b, ",\"devices\":[");
  for (io_service_t s; it && (s = nextPhone(it, &id, &name)); IOObjectRelease(s)) {
    if (comma) put(b, &comma, 1);
    comma = ',';
    puts_(b, "{\"id\":"); addText(b, id); puts_(b, ",\"name\":"); addText(b, name); puts_(b, "}");
    free(id);
    free(name);
  }
  puts_(b, "]");
  if (it) IOObjectRelease(it);
}

static IOReturn control(Phone *p, uint8_t type, uint8_t request, void *data, uint16_t len) {
  IOUSBDevRequestTO r = { .bmRequestType = type, .bRequest = request, .wLength = len, .pData = data, .noDataTimeout = 1000, .completionTimeout = 1000 };
  UInt8 number = 0;
  (*p->usb)->GetInterfaceNumber(p->usb, &number);
  r.wIndex = number;
  return (*p->usb)->ControlRequestTO(p->usb, 0, &r);
}

/// throws away what the phone still wanted to send
static void drain(Phone *p) {
  static uint8_t junk[CHUNK];
  for (int i = 0; i < 64; i++) {
    UInt32 n = sizeof junk;
    if ((*p->usb)->ReadPipeTO(p->usb, p->in, junk, &n, 300, 1000)) break;
  }
  (*p->usb)->ClearPipeStallBothEnds(p->usb, p->in);
  (*p->usb)->ClearPipeStallBothEnds(p->usb, p->out);
}

/// a copy was stopped in the middle: tells the phone (it deletes the part of a file that has arrived) and waits until it is ready again
static void cancel(Phone *p, uint32_t tid) {
  uint8_t d[6] = { 0x01, 0x40 };
  memcpy(d + 2, &tid, 4);
  control(p, 0x21, 0x64, d, sizeof d);
  drain(p);
  for (int i = 0; i < 20; i++) {
    uint8_t s[32] = { 0 };
    if (control(p, 0xA1, 0x67, s, sizeof s) || (s[2] | s[3] << 8) != 0x2019) break; // 0x2019: busy
    usleep(100000);
  }
}

/// what goes with a command: something to send (from the memory or a file) or a place for the answer (the memory or a file)
typedef struct {
  const Buf *out; FILE *from; uint64_t size; // to the phone
  Buf *in; FILE *to; uint64_t got;           // from the phone
  int job;                                   // the number of the copy: progress, can be stopped
  int wait;                                  // seconds until the phone has to answer
  uint32_t answer[5];
} Data;

/// one command -> the code of the answer (0x2001: fine) or -1
static int ask(Phone *p, uint16_t code, int n, const uint32_t *args, Data *d) {
  static uint8_t b[CHUNK];
  Data none = { 0 };
  if (!d) d = &none;
  UInt32 wait = (UInt32)(d->wait ? d->wait : 30) * 1000;
  uint32_t tid = code == OPEN_SESSION ? 0 : ++p->tid, len = 12 + 4 * (uint32_t)n;
  uint16_t kind = 1;
  memcpy(b, &len, 4); memcpy(b + 4, &kind, 2); memcpy(b + 6, &code, 2); memcpy(b + 8, &tid, 4);
  if (n) memcpy(b + 12, args, 4 * (size_t)n);
  if ((*p->usb)->WritePipeTO(p->usb, p->out, b, len, 5000, 10000)) return lost();

  if (d->out || d->from) {
    uint64_t left = d->out ? d->out->n : d->size, all = left + 12, at = 0;
    len = all >= UNKNOWN ? UNKNOWN : (uint32_t)all;
    kind = 2;
    memcpy(b, &len, 4); memcpy(b + 4, &kind, 2); memcpy(b + 6, &code, 2); memcpy(b + 8, &tid, 4);
    size_t head = 12;
    do {
      size_t m = left < CHUNK - head ? (size_t)left : CHUNK - head;
      const char *bad = NULL;
      if (d->out) memcpy(b + head, d->out->p + at, m);
      else if (fread(b + head, 1, m, d->from) != m) bad = "EREAD";
      if (d->job && stopped(d->job)) bad = "ECANCEL";
      if (bad) { cancel(p, tid); return bad[1] == 'C' ? fail(bad, "Cancelled") : fail(bad, "The file could not be read to its end."); }
      IOReturn r = (*p->usb)->WritePipeTO(p->usb, p->out, b, (UInt32)(head + m), wait, wait * 2);
      if (r == kIOUSBPipeStalled) { // the phone refuses the rest, its answer says why
        (*p->usb)->ClearPipeStallBothEnds(p->usb, p->out);
        break;
      }
      if (r) return lost();
      if (d->job) moved(m);
      left -= m;
      at += m;
      head = 0;
    } while (left);
    // the end of the data is a packet that is not full
    if (!left && all % p->packet == 0 && (*p->usb)->WritePipeTO(p->usb, p->out, b, 0, 5000, 5000)) return lost();
  }

  if (d->in) d->in->n = 0;
  for (;;) {
    UInt32 s = CHUNK;
    if ((*p->usb)->ReadPipeTO(p->usb, p->in, b, &s, wait, wait * 2)) return lost();
    if (s < 12) continue; // the empty packet after data
    uint16_t c;
    uint32_t t;
    memcpy(&len, b, 4); memcpy(&kind, b + 4, 2); memcpy(&c, b + 6, 2); memcpy(&t, b + 8, 4);
    if (kind == 3) {
      if (t != tid && code != OPEN_SESSION && code != CLOSE_SESSION) continue; // late, of a command that was stopped
      memset(d->answer, 0, sizeof d->answer);
      memcpy(d->answer, b + 12, s - 12 < sizeof d->answer ? s - 12 : sizeof d->answer);
      return c;
    }
    if (kind != 2) return lost();
    uint64_t want = len == UNKNOWN ? UINT64_MAX : len, have = 0;
    size_t head = 12;
    bool full = false;
    for (;;) {
      size_t m = s - head;
      if (d->to) {
        if (!full && fwrite(b + head, 1, m, d->to) != m) full = true;
        if (full || (d->job && stopped(d->job))) {
          cancel(p, tid);
          return full ? fail("EWRITE", "The file could not be written: %s", strerror(errno)) : fail("ECANCEL", "Cancelled");
        }
      } else if (d->in) put(d->in, b + head, m);
      d->got += m;
      if (d->job && d->to) moved(m);
      have += s;
      if (have >= want || (want == UINT64_MAX && s < CHUNK)) break;
      head = 0;
      s = CHUNK;
      if ((*p->usb)->ReadPipeTO(p->usb, p->in, b, &s, wait, wait * 2)) return lost();
    }
  }
}

/// the answer of the phone as an error for the user
static int refused(int code, const char *what) {
  if (code < 0) return -1;
  if (code == STORE_FULL) return fail("ENOSPC", "There is not enough space on the phone.");
  if (code == READ_ONLY || code == PROTECTED || code == DENIED) return fail("EACCES", "The phone does not allow this: %s", what);
  return fail("EPHONE", "The phone refused: %s (0x%04X)", what, code);
}

// ------------------------------------------------------------------ the connection
static void forgetAll(Phone *p) {
  for (size_t i = 0; i < p->count; i++) { free(p->items[i].path); free(p->items[i].name); }
  for (size_t i = 0; i < p->nlisted; i++) free(p->listed[i].path);
  free(p->items);
  free(p->listed);
  p->items = NULL;
  p->listed = NULL;
  p->count = p->room = p->nlisted = 0;
}

static void closePhone(Phone *p, bool polite) {
  if (p->usb) {
    if (polite) ask(p, CLOSE_SESSION, 0, NULL, &(Data){ .wait = 2 });
    (*p->usb)->USBInterfaceClose(p->usb);
    (*p->usb)->Release(p->usb);
  }
  forgetAll(p);
  free(p->id);
  free(p);
}

static Usb **openUsb(io_service_t s) {
  IOCFPlugInInterface **plug = NULL;
  Usb **usb = NULL;
  SInt32 score;
  if (IOCreatePlugInInterfaceForService(s, kIOUSBInterfaceUserClientTypeID, kIOCFPlugInInterfaceID, &plug, &score) || !plug) { lost(); return NULL; }
  (*plug)->QueryInterface(plug, CFUUIDGetUUIDBytes(kIOUSBInterfaceInterfaceID500), (LPVOID *)&usb);
  (*plug)->Release(plug);
  if (!usb) { lost(); return NULL; }
  IOReturn r = kIOReturnError;
  // macOS itself looks for pictures on a new device and may hold it for a moment
  for (int i = 0; i < 10; i++) {
    r = i % 2 ? (*usb)->USBInterfaceOpenSeize(usb) : (*usb)->USBInterfaceOpen(usb);
    if (r != kIOReturnExclusiveAccess) break;
    usleep(200000);
  }
  if (!r) return usb;
  if (r == kIOReturnExclusiveAccess) fail("EBUSY", BUSY); else lost();
  (*usb)->Release(usb);
  return NULL;
}

static Phone *openPhone(const char *wanted) {
  io_iterator_t it = interfaces();
  io_service_t s = 0;
  char *id, *name;
  while (it && (s = nextPhone(it, &id, &name))) {
    bool yes = !strcmp(id, wanted);
    free(id);
    free(name);
    if (yes) break;
    IOObjectRelease(s);
  }
  if (it) IOObjectRelease(it);
  if (!s) { lost(); return NULL; }
  Usb **usb = openUsb(s);
  IOObjectRelease(s);
  if (!usb) return NULL;
  Phone *p = must(calloc(1, sizeof *p));
  p->usb = usb;
  p->id = copyOf(wanted);
  UInt8 pipes = 0;
  (*usb)->GetNumEndpoints(usb, &pipes);
  for (UInt8 i = 1; i <= pipes; i++) {
    UInt8 dir, no, type, interval;
    UInt16 max;
    if ((*usb)->GetPipeProperties(usb, i, &dir, &no, &type, &max, &interval) || type != kUSBBulk) continue;
    if (dir == kUSBIn) p->in = i; else { p->out = i; p->packet = max; }
  }
  if (!p->in || !p->out || !p->packet) { closePhone(p, false); lost(); return NULL; }
  uint32_t one = 1;
  int r = ask(p, OPEN_SESSION, 1, &one, &(Data){ .wait = 5 });
  if (r == SESSION_OPEN) { // of a program that did not say goodbye
    ask(p, CLOSE_SESSION, 0, NULL, &(Data){ .wait = 5 });
    r = ask(p, OPEN_SESSION, 1, &one, &(Data){ .wait = 5 });
  }
  if (r < 0) {
    control(p, 0x21, 0x66, NULL, 0); // reset: a copy was cut off in the middle
    drain(p);
    r = ask(p, OPEN_SESSION, 1, &one, &(Data){ .wait = 5 });
  }
  if (r != OK && r != SESSION_OPEN) { closePhone(p, false); lost(); return NULL; }
  Buf b = { 0 };
  if (ask(p, DEVICE_INFO, 0, NULL, &(Data){ .in = &b }) == OK && !getenv("COMMANDER_MTP_PLAIN")) {
    Reader x = { b.p, b.n, 0, false };
    skip(&x, 8);
    free(str(&x));
    skip(&x, 2);
    for (uint32_t n = (uint32_t)num(&x, 4); n && !x.bad; n--) {
      uint64_t op = num(&x, 2);
      if (op == PARTIAL64) p->partial = true; else if (op == PROP_LIST) p->proplist = true; else if (op == SET_PROP) p->setprop = true;
    }
  } else p->setprop = true; // (asked: the phone says no itself)
  free(b.p);
  return p;
}

// ------------------------------------------------------------------ the files
static uint32_t hashOf(const char *s) { uint32_t h = 2166136261u; for (; *s; s++) h = (h ^ (uint8_t)*s) * 16777619u; return h; }
static char *join(const char *dir, const char *name) { return text("%s/%s", strcmp(dir, "/") ? dir : "", name); }
static char *parentOf(const char *path) { const char *i = strrchr(path, '/'); return !i || i == path ? copyOf("/") : must(strndup(path, (size_t)(i - path))); }
static bool isStorage(const char *path) { const char *i = strrchr(path, '/'); return !i || i == path; }

/// is this path in the folder (deep: or anywhere below it)?
static bool inside(const char *path, const char *dir, bool deep) {
  size_t n = strcmp(dir, "/") ? strlen(dir) : 0;
  return !strncmp(path, dir, n) && path[n] == '/' && (deep || !strchr(path + n + 1, '/'));
}

static Item *known(Phone *p, const char *path) {
  uint32_t h = hashOf(path);
  for (size_t i = 0; i < p->count; i++) if (p->items[i].hash == h && !strcmp(p->items[i].path, path)) return &p->items[i];
  return NULL;
}
/// the same, a name with letters in another form counts, too
static Item *knownAs(Phone *p, const char *path) {
  Item *it = known(p, path);
  if (it) return it;
  char *want = composed(path), *dir = parentOf(path);
  for (size_t i = 0; i < p->count && !it; i++) {
    if (!inside(p->items[i].path, dir, false)) continue;
    char *is = composed(p->items[i].path);
    if (!strcmp(is, want)) it = &p->items[i];
    free(is);
  }
  free(want);
  free(dir);
  return it;
}

/// takes over the texts of the item
static void remember(Phone *p, Item it) {
  if (p->count == p->room) p->items = must(realloc(p->items, (p->room = p->room * 2 + 64) * sizeof(Item)));
  it.hash = hashOf(it.path);
  p->items[p->count++] = it;
}

/// forgets what is in a folder, or an object with everything below it
static void forget(Phone *p, const char *path, bool itself) {
  size_t k = 0;
  for (size_t i = 0; i < p->count; i++) {
    Item *it = &p->items[i];
    if (itself ? !strcmp(it->path, path) || inside(it->path, path, true) : inside(it->path, path, false)) { free(it->path); free(it->name); } else p->items[k++] = *it;
  }
  p->count = k;
  k = 0;
  for (size_t i = 0; i < p->nlisted; i++) {
    if (!strcmp(p->listed[i].path, path) || (itself && inside(p->listed[i].path, path, true))) free(p->listed[i].path); else p->listed[k++] = p->listed[i];
  }
  p->nlisted = k;
}

typedef struct { uint32_t id; bool there, dir; int64_t size, time; char *name; } Found;
static int byId(const void *a, const void *b) { uint32_t x = ((const Found *)a)->id, y = ((const Found *)b)->id; return x < y ? -1 : x > y; }

/// one property (or all) of everything in a folder with one question -> 1: the phone answered, 0: it did not want to, -1: it is gone.
/// has: what is known of each object: 1 name, 2 kind, 4 size, 8 date
static int readProp(Phone *p, uint32_t folder, uint32_t which, Found *f, size_t n, uint8_t *has) {
  Buf b = { 0 };
  uint32_t a[5] = { folder == ROOT ? 0 : folder, 0, which, 0, 1 };
  int r = ask(p, PROP_LIST, 5, a, &(Data){ .in = &b, .wait = 120 });
  if (r != OK) { free(b.p); return r < 0 ? -1 : 0; }
  Reader x = { b.p, b.n, 0, false };
  Found *it = NULL;
  for (uint32_t k = (uint32_t)num(&x, 4); k && !x.bad; k--) {
    Found key = { .id = (uint32_t)num(&x, 4) };
    uint16_t prop = (uint16_t)num(&x, 2), type = (uint16_t)num(&x, 2);
    if (!it || it->id != key.id) it = bsearch(&key, f, n, sizeof *f, byId);
    if (type == 0xFFFF) {
      char *s = str(&x);
      if (it && prop == P_FILENAME && !x.bad) { free(it->name); it->name = s; has[it - f] |= 1; s = NULL; }
      if (it && prop == P_MODIFIED && s) { it->time = date(s); has[it - f] |= 8; }
      free(s);
    } else if (type & 0x4000) {
      uint64_t m = num(&x, 4);
      int size = (type & 0xFF) >= 9 ? 16 : 1 << (((type & 0xFF) - 1) / 2);
      skip(&x, m * (uint64_t)size);
    } else if (type >= 1 && type <= 8) {
      uint64_t v = num(&x, 1 << ((type - 1) / 2));
      if (it && prop == P_FORMAT) { it->dir = v == FOLDER; has[it - f] |= 2; }
      if (it && prop == P_SIZE) { it->size = (int64_t)v; has[it - f] |= 4; }
    } else if (type == 9 || type == 10) skip(&x, 16);
    else break; // unknown: the rest cannot be read
  }
  free(b.p);
  return 1;
}

/// everything in a folder with few questions; what the phone does not tell is asked for one by one later
static int readProps(Phone *p, uint32_t folder, Found *f, size_t n) {
  uint8_t *has = must(calloc(n, 1));
  int r = readProp(p, folder, 0xFFFFFFFF, f, n, has);
  // A real Motorola refuses "all" for a folder with photos (0xA801), but tells one property after the other
  static const uint32_t each[] = { P_FILENAME, P_FORMAT, P_SIZE, P_MODIFIED };
  if (!r) { r = 1; for (int i = 0; i < 4 && r > 0; i++) r = readProp(p, folder, each[i], f, n, has); }
  // complete: name, kind and date, of a file its size as well
  for (size_t i = 0; i < n; i++) f[i].there = (has[i] & 11) == 11 && (f[i].dir || has[i] & 4);
  free(has);
  return r < 0 ? -1 : 0;
}

/// one object; there stays false when it was deleted on the phone meanwhile
static int readInfo(Phone *p, Found *f) {
  Buf b = { 0 };
  int r = ask(p, OBJECT_INFO, 1, &f->id, &(Data){ .in = &b });
  if (r == OK) {
    Reader x = { b.p, b.n, 0, false };
    skip(&x, 4);
    f->dir = num(&x, 2) == FOLDER;
    skip(&x, 2);
    f->size = (int64_t)num(&x, 4);
    skip(&x, 40);
    free(f->name);
    f->name = str(&x);
    free(str(&x)); // when the picture was taken
    char *t = str(&x);
    f->time = date(t);
    free(t);
    f->there = *f->name != 0;
    if (f->size == UNKNOWN && !f->dir) {
      uint32_t a[2] = { f->id, P_SIZE };
      if ((r = ask(p, GET_PROP, 2, a, &(Data){ .in = &b })) == OK && b.n == 8) memcpy(&f->size, b.p, 8);
    }
  }
  free(b.p);
  return r < 0 ? -1 : 0;
}

/// adds a name to the list of a folder. A phone may have two objects with one name there: each needs a name of its own, or the wrong one would be deleted
static void addItem(Phone *p, const char *dir, size_t from, const Found *f, uint32_t storage) {
  char *name = copyOf(*f->name ? f->name : "?");
  for (char *c = name; *c; c++) if (*c == '/') *c = '_';
  char *path = join(dir, name);
  const char *dot = strrchr(name, '.');
  int stem = dot && dot != name ? (int)(dot - name) : (int)strlen(name);
  char *one = copyOf(name);
  for (int n = 2;; n++) {
    uint32_t h = hashOf(path);
    size_t i = from;
    while (i < p->count && !(p->items[i].hash == h && !strcmp(p->items[i].path, path))) i++;
    if (i == p->count) break;
    free(one);
    free(path);
    one = text("%.*s (%d)%s", stem, name, n, name + stem);
    path = join(dir, one);
  }
  free(name);
  remember(p, (Item){ .path = path, .name = one, .id = f->id, .storage = storage, .dir = f->dir, .size = f->dir ? -1 : f->size, .time = f->time });
}

static void listedNow(Phone *p, const char *path) {
  p->listed = must(realloc(p->listed, (p->nlisted + 1) * sizeof(Listed)));
  p->listed[p->nlisted++] = (Listed){ copyOf(path), time(NULL) };
}

static int storages(Phone *p) {
  Buf b = { 0 }, info = { 0 };
  int r = ask(p, STORAGE_IDS, 0, NULL, &(Data){ .in = &b });
  if (r != OK) { free(b.p); return refused(r, "the list of its storages"); }
  forget(p, "/", false);
  size_t from = p->count;
  Reader x = { b.p, b.n, 0, false };
  for (uint32_t n = (uint32_t)num(&x, 4); n && !x.bad; n--) {
    uint32_t id = (uint32_t)num(&x, 4);
    if (x.bad || !(id & 0xFFFF)) continue; // a slot without a card
    r = ask(p, STORAGE_INFO, 1, &id, &(Data){ .in = &info });
    if (r < 0) break;
    if (r != OK) continue;
    Reader y = { info.p, info.n, 0, false };
    skip(&y, 26);
    char *name = str(&y), *label = str(&y);
    if (!*name) { free(name); name = *label ? copyOf(label) : text("Storage %x", id); }
    addItem(p, "/", from, &(Found){ .id = ROOT, .dir = true, .name = name }, id);
    free(name);
    free(label);
  }
  free(b.p);
  free(info.p);
  if (r < 0) return -1;
  listedNow(p, "/");
  return 0;
}

static Item *find(Phone *p, const char *path);

static int list(Phone *p, const char *path) {
  if (!strcmp(path, "/")) return storages(p);
  Item *d = find(p, path);
  if (!d) return -1;
  if (!d->dir) return fail("ENOTDIR", "Not a folder: %s", path);
  uint32_t folder = d->id, storage = d->storage;
  char *dir = copyOf(d->path);
  Buf b = { 0 };
  uint32_t a[3] = { storage, 0, folder };
  int r = ask(p, OBJECT_HANDLES, 3, a, &(Data){ .in = &b, .wait = 120 });
  if (r != OK) {
    free(b.p);
    free(dir);
    if (r == INVALID_HANDLE) { char *up = parentOf(path); forget(p, up, false); free(up); return fail("ENOENT", "Not found on the phone: %s", path); }
    return refused(r, path);
  }
  Reader x = { b.p, b.n, 0, false };
  size_t n = (size_t)num(&x, 4);
  if (n > (b.n < 4 ? 0 : (b.n - 4) / 4)) n = b.n < 4 ? 0 : (b.n - 4) / 4;
  Found *f = must(calloc(n + 1, sizeof *f));
  for (size_t i = 0; i < n; i++) f[i].id = (uint32_t)num(&x, 4);
  free(b.p);
  qsort(f, n, sizeof *f, byId);
  r = 0;
  if (n > 1 && p->proplist) r = readProps(p, folder, f, n);
  for (size_t i = 0; i < n && !r; i++) {
    if (f[i].there) continue;
    if (stopped(0)) r = fail("ECANCEL", "Cancelled"); else r = readInfo(p, &f[i]);
  }
  if (!r) {
    forget(p, dir, false);
    size_t from = p->count;
    for (size_t i = 0; i < n; i++) if (f[i].there) addItem(p, dir, from, &f[i], storage);
    listedNow(p, dir);
  }
  for (size_t i = 0; i < n; i++) free(f[i].name);
  free(f);
  free(dir);
  return r;
}

/// the object with this path, or NULL and an error. The pointer is good until the next list
static Item *find(Phone *p, const char *path) {
  Item *it = knownAs(p, path);
  if (it) return it;
  if (!strcmp(path, "/")) { fail("EROOT", "Open a storage of the phone first (Internal storage, SD card)."); return NULL; }
  char *dir = parentOf(path);
  int r = list(p, dir);
  free(dir);
  if (r) return NULL;
  if (!(it = knownAs(p, path))) fail("ENOENT", "Not found on the phone: %s", path);
  return it;
}

static Item *folderAt(Phone *p, const char *path) {
  Item *d = find(p, path);
  if (d && !d->dir) { fail("ENOTDIR", "Not a folder: %s", path); return NULL; }
  return d;
}

/// what is at this place now -> 0 (it: NULL when there is nothing) or -1. old: the list of the folder may be some seconds old
static int look(Phone *p, const char *path, bool old, Item **it) {
  char *dir = parentOf(path);
  bool good = false;
  *it = NULL;
  for (size_t i = 0; old && i < p->nlisted; i++) if (!strcmp(p->listed[i].path, dir) && time(NULL) - p->listed[i].at < FRESH) good = true;
  int r = good ? 0 : list(p, dir);
  free(dir);
  if (!r) *it = knownAs(p, path);
  return r;
}

/// announces a new object -> its number, or 0
static uint32_t create(Phone *p, uint32_t storage, uint32_t parent, const char *name, bool dir, uint64_t size, time_t time) {
  Buf b = { 0 };
  char t[32] = "";
  struct tm l;
  if (time && localtime_r(&time, &l)) strftime(t, sizeof t, "%Y%m%dT%H%M%S", &l);
  put32(&b, storage);
  put16(&b, dir ? FOLDER : 0x3000);
  put16(&b, 0);
  put32(&b, size >= UNKNOWN ? UNKNOWN : (uint32_t)size);
  put16(&b, 0);
  for (int i = 0; i < 6; i++) put32(&b, 0); // no picture in it
  put32(&b, parent == ROOT ? 0 : parent);
  put16(&b, dir ? 1 : 0);
  put32(&b, 0);
  put32(&b, 0);
  uint32_t id = 0;
  if (!putString(&b, name)) fail("ENAMETOOLONG", "The name is too long for the phone: %s", name);
  else {
    putString(&b, "");
    putString(&b, t);
    putString(&b, "");
    uint32_t a[2] = { storage, parent };
    Data d = { .out = &b };
    int r = ask(p, SEND_INFO, 2, a, &d);
    if (r != OK) refused(r, name);
    else if (!(id = d.answer[2])) fail("EPHONE", "The phone did not create %s", name);
  }
  free(b.p);
  return id;
}

static int makeDir(Phone *p, const char *parent, const char *given) {
  Item *d = folderAt(p, parent), *there;
  if (!d) return -1;
  uint32_t storage = d->storage, id = d->id;
  char *dir = copyOf(d->path), *name = composed(given), *path = join(dir, name);
  int r = look(p, path, false, &there);
  if (!r && there) r = fail("EEXIST", there->dir ? "The folder already exists." : "A file with this name already exists.");
  if (!r) {
    uint32_t made = create(p, storage, id, name, true, 0, 0);
    if (made) remember(p, (Item){ .path = copyOf(path), .name = copyOf(name), .id = made, .storage = storage, .dir = true, .size = -1, .time = (int64_t)time(NULL) * 1000 });
    else r = -1;
  }
  free(dir);
  free(name);
  free(path);
  return r;
}

static int setName(Phone *p, uint32_t id, const char *name) {
  if (!p->setprop) return fail("ENOTSUP", "This device cannot rename files.");
  Buf b = { 0 };
  uint32_t a[2] = { id, P_FILENAME };
  int r = putString(&b, name) ? ask(p, SET_PROP, 2, a, &(Data){ .out = &b }) : fail("ENAMETOOLONG", "The name is too long for the phone: %s", name);
  free(b.p);
  return r == OK ? 0 : refused(r, name);
}

static int renameTo(Phone *p, const char *path, const char *given) {
  if (isStorage(path)) return fail("EROOT", "A storage of the phone cannot be renamed.");
  Item *it = find(p, path), *there;
  if (!it) return -1;
  uint32_t id = it->id;
  char *old = copyOf(it->path), *dir = parentOf(old), *name = composed(given), *to = join(dir, name);
  int r = strcasecmp(old, to) ? look(p, to, false, &there) : (there = NULL, 0);
  if (!r && there && there->id != id) r = fail("EEXIST", "The name is already used: %s", name);
  if (!r) r = setName(p, id, name);
  if (!r) { forget(p, old, true); forget(p, dir, false); }
  free(old);
  free(dir);
  free(name);
  free(to);
  return r;
}

static int removeId(Phone *p, uint32_t storage, uint32_t id, bool dir, const char *name) {
  uint32_t a[2] = { id, 0 };
  int r = ask(p, DELETE_OBJECT, 2, a, &(Data){ .wait = 300 });
  if (r == OK || r == INVALID_HANDLE) return 0;
  if (r < 0 || !dir) return refused(r, name);
  // some devices delete only an empty folder
  Buf b = { 0 };
  uint32_t q[3] = { storage, 0, id };
  int l = ask(p, OBJECT_HANDLES, 3, q, &(Data){ .in = &b, .wait = 120 });
  Reader x = { b.p, b.n, 0, false };
  uint32_t n = l == OK ? (uint32_t)num(&x, 4) : 0;
  bool any = n > 0;
  int bad = l < 0 ? -1 : 0;
  for (; n && !bad; n--) {
    uint32_t child = (uint32_t)num(&x, 4);
    if (x.bad) break;
    Found f = { .id = child };
    bad = readInfo(p, &f);
    if (!bad && f.there) bad = removeId(p, storage, child, f.dir, f.name);
    free(f.name);
  }
  free(b.p);
  if (bad) return -1;
  if (any) r = ask(p, DELETE_OBJECT, 2, a, &(Data){ .wait = 300 });
  return r == OK || r == INVALID_HANDLE ? 0 : refused(r, name);
}

static int removeAt(Phone *p, const char *path) {
  if (isStorage(path)) return fail("EROOT", "A storage of the phone cannot be deleted.");
  Item *it;
  if (look(p, path, true, &it)) return errCode[0] && !strcmp(errCode, "ENOENT") ? 0 : -1;
  if (!it) return 0; // already gone
  char *is = copyOf(it->path), *name = copyOf(it->name);
  int r = removeId(p, it->storage, it->id, it->dir, name);
  if (!r) {
    // the list of the folder stays good for the next one
    forget(p, is, true);
  } else { char *dir = parentOf(is); forget(p, dir, false); free(dir); }
  free(is);
  free(name);
  return r;
}

static int download(Phone *p, const char *path, const char *file, int job) {
  Item *it = find(p, path);
  if (!it) return -1;
  if (it->dir) return fail("EISDIR", "This is a folder: %s", path);
  uint32_t id = it->id;
  int64_t size = it->size;
  FILE *f = fopen(file, "wb");
  if (!f) return fail("EWRITE", "The file could not be written: %s", strerror(errno));
  uint64_t all = 0;
  int r = 0;
  if (p->partial) {
    Buf b = { 0 };
    while (!r && all < (uint64_t)size) {
      uint32_t a[4] = { id, (uint32_t)all, (uint32_t)(all >> 32), PART };
      Data d = { .in = &b };
      if (stopped(job)) { r = fail("ECANCEL", "Cancelled"); break; }
      int c = ask(p, PARTIAL64, 4, a, &d);
      if (c != OK) { r = c == INVALID_HANDLE ? fail("ENOENT", "Not found on the phone: %s", path) : refused(c, path); break; }
      if (!b.n) break;
      if (fwrite(b.p, 1, b.n, f) != b.n) { r = fail("EWRITE", "The file could not be written: %s", strerror(errno)); break; }
      all += b.n;
      moved(b.n);
    }
    free(b.p);
  } else {
    Data d = { .to = f, .job = job };
    int c = ask(p, GET_OBJECT, 1, &id, &d);
    if (c != OK) r = c == INVALID_HANDLE ? fail("ENOENT", "Not found on the phone: %s", path) : refused(c, path);
    all = d.got;
  }
  if (fclose(f) && !r) r = fail("EWRITE", "The file could not be written: %s", strerror(errno));
  if (!r && size != UNKNOWN && all < (uint64_t)size) r = fail("ESHORT", "The phone sent only a part of the file.");
  if (r) unlink(file);
  if (r && !strcmp(errCode, "ENOENT")) { char *dir = parentOf(path); forget(p, dir, false); free(dir); }
  return r;
}

/// A phone cannot replace a file: the new one is sent under another name first, and only when it is complete the old one is deleted.
static int upload(Phone *p, const char *file, const char *to, const char *given, bool overwrite, int job) {
  Item *d = folderAt(p, to), *old;
  if (!d) return -1;
  uint32_t storage = d->storage, parent = d->id, oldId = 0;
  struct stat st;
  FILE *f = fopen(file, "rb");
  if (!f || fstat(fileno(f), &st) || !S_ISREG(st.st_mode)) { int e = f ? EINVAL : errno; if (f) fclose(f); return fail("EREAD", "The file could not be read: %s", strerror(e)); }
  char *dir = copyOf(d->path), *name = composed(given), *path = join(dir, name), *send = copyOf(name);
  int r = look(p, path, true, &old);
  if (!r && old && old->dir) r = fail("EISDIR", "A folder with this name already exists: %s", name);
  if (!r && old && !overwrite) r = fail("EEXIST", "already exists");
  if (!r && old) {
    oldId = old->id;
    char *is = copyOf(old->path);
    free(path);
    path = is;
    for (int i = 0;; i++) {
      free(send);
      send = i ? text("%s.cmdr-new%d", name, i) : text("%s.cmdr-new", name);
      char *x = join(dir, send);
      bool used = known(p, x) != NULL;
      free(x);
      if (!used) break;
    }
  }
  uint32_t id = 0;
  if (!r && stopped(job)) r = fail("ECANCEL", "Cancelled");
  if (!r && !(id = create(p, storage, parent, send, false, (uint64_t)st.st_size, st.st_mtimespec.tv_sec))) r = -1;
  if (id) {
    int c = ask(p, SEND_OBJECT, 0, NULL, &(Data){ .from = f, .size = (uint64_t)st.st_size, .job = job, .wait = 120 });
    if (c != OK) {
      r = refused(c, name);
      if (!gone) { // nothing of it stays there
        char code[sizeof errCode], why[sizeof errText];
        memcpy(code, errCode, sizeof code);
        memcpy(why, errText, sizeof why);
        removeId(p, storage, id, false, send);
        bool dead = gone;
        memcpy(errCode, code, sizeof code);
        memcpy(errText, why, sizeof why);
        gone = dead;
      }
      forget(p, dir, false);
    }
  }
  if (!r && oldId) {
    if ((r = removeId(p, storage, oldId, false, name))) {
      char code[sizeof errCode], why[sizeof errText];
      memcpy(code, errCode, sizeof code);
      memcpy(why, errText, sizeof why);
      if (!gone) { removeId(p, storage, id, false, send); memcpy(errCode, code, sizeof code); memcpy(errText, why, sizeof why); } // the old file stays as it was
      forget(p, dir, false);
    } else {
      forget(p, path, true);
      if ((r = setName(p, id, name))) {
        char why[512];
        snprintf(why, sizeof why, "%s", errText);
        forget(p, dir, false);
        fail("ERENAME", "The file was copied, but the phone did not give it its name. It is called %s now. %s", send, why);
      }
    }
  }
  if (!r) remember(p, (Item){ .path = join(dir, name), .name = copyOf(name), .id = id, .storage = storage, .size = st.st_size, .time = (int64_t)st.st_mtimespec.tv_sec * 1000 });
  fclose(f);
  free(dir);
  free(name);
  free(path);
  free(send);
  return r;
}

// ------------------------------------------------------------------ the program
static Phone *phones[16];

static void drop(const char *id, bool polite) {
  for (int i = 0; i < 16; i++) if (phones[i] && !strcmp(phones[i]->id, id)) { closePhone(phones[i], polite); phones[i] = NULL; }
}
static Phone *get(const char *id) {
  int at = -1;
  for (int i = 0; i < 16; i++) {
    if (phones[i] && !strcmp(phones[i]->id, id)) return phones[i];
    if (!phones[i] && at < 0) at = i;
  }
  if (at < 0) { fail("EMANY", "Too many phones."); return NULL; }
  return phones[at] = openPhone(id);
}

static int work(Job *j, Buf *b) {
  if (!strcmp(j->op, "devices")) { devices(b); return 0; }
  if (!strcmp(j->op, "close")) { drop(j->device, true); return 0; }
  Phone *p = get(j->device);
  if (!p) return -1;
  // a path without a slash at its end
  size_t n = strlen(j->path);
  while (n > 1 && j->path[n - 1] == '/') j->path[--n] = 0;
  if (!n) { free(j->path); j->path = copyOf("/"); }
  if (!strcmp(j->op, "list")) {
    if (list(p, j->path)) return -1;
    Item *d = strcmp(j->path, "/") ? knownAs(p, j->path) : NULL;
    const char *dir = d ? d->path : "/";
    bool any = false;
    puts_(b, ",\"items\":[");
    for (size_t i = 0; i < p->count; i++) {
      Item *it = &p->items[i];
      if (!inside(it->path, dir, false)) continue;
      puts_(b, any ? ",{\"name\":" : "{\"name\":");
      addText(b, it->name);
      add(b, ",\"isDir\":%s,\"size\":%lld,\"mtime\":%lld}", it->dir ? "true" : "false", (long long)it->size, (long long)it->time);
      any = true;
    }
    puts_(b, "]");
    return 0;
  }
  if (!strcmp(j->op, "mkdir")) return makeDir(p, j->path, j->name);
  if (!strcmp(j->op, "rename")) return renameTo(p, j->path, j->name);
  if (!strcmp(j->op, "delete")) return removeAt(p, j->path);
  if (!strcmp(j->op, "download")) return download(p, j->path, j->file, j->n);
  if (!strcmp(j->op, "upload")) return upload(p, j->file, j->path, j->name, j->overwrite, j->n);
  return fail("EOP", "Unknown command: %s", j->op);
}

/// one thing after the other, as MTP demands
static void *loop(void *none) {
  for (;;) {
    pthread_mutex_lock(&lock);
    while (!first && !closing) pthread_cond_wait(&wake, &lock);
    struct Node *q = closing ? NULL : first;
    if (q && !(first = q->next)) last = NULL;
    pthread_mutex_unlock(&lock);
    if (!q) break;
    Job *j = &q->job;
    Buf b = { 0 };
    add(&b, "{\"n\":%d,\"ok\":true", j->n);
    size_t start = b.n;
    memset(&progress, 0, sizeof progress);
    progress.n = j->n;
    gone = false;
    int r = work(j, &b);
    if (r && gone) {
      drop(j->device, false);
      // unplugged and plugged in again since the last time: once more with a new connection. Not a copy or a deletion: they may be half done
      if (!strcmp(j->op, "list")) { b.n = start; gone = false; if ((r = work(j, &b)) && gone) drop(j->device, false); }
    }
    tell();
    if (r) {
      b.n = 0;
      add(&b, "{\"n\":%d,\"error\":", j->n);
      addText(&b, errText);
      puts_(&b, ",\"code\":");
      addText(&b, errCode);
    }
    puts_(&b, "}");
    pthread_mutex_lock(&lock);
    for (int i = 0; i < 64; i++) if (cancelled[i] == j->n) cancelled[i] = 0;
    pthread_mutex_unlock(&lock);
    say(&b);
    free(b.p);
    freeJob(j);
    free(q);
  }
  for (int i = 0; i < 16; i++) if (phones[i]) closePhone(phones[i], true);
  return none;
}

int main(void) {
  signal(SIGPIPE, SIG_IGN);
  pthread_t t;
  if (pthread_create(&t, NULL, loop, NULL)) return 1;
  char *line = NULL;
  size_t room = 0;
  while (getline(&line, &room, stdin) > 0) {
    Job j;
    if (!readJob(line, &j)) continue;
    pthread_mutex_lock(&lock);
    if (!strcmp(j.op, "cancel")) {
      cancelled[ncancelled++ % 64] = j.target;
      freeJob(&j);
    } else {
      struct Node *q = must(calloc(1, sizeof *q));
      q->job = j;
      if (last) last->next = q; else first = q;
      last = q;
      pthread_cond_signal(&wake);
    }
    pthread_mutex_unlock(&lock);
  }
  // the program has ended or needs no phone any more: a copy is stopped, the phone gets its goodbye
  pthread_mutex_lock(&lock);
  closing = true;
  pthread_cond_signal(&wake);
  pthread_mutex_unlock(&lock);
  signal(SIGALRM, SIG_DFL);
  alarm(10);
  pthread_join(t, NULL);
  return 0;
}
