'use strict';
// Help text, English (the master text: a section that another language does not have is shown in English). Format: see help.js.
HELP_TEXT.en = {
  ui: {
    title: 'Help',
    search: 'Search the help',
    close: 'Close',
    none: 'Nothing found.',
    found: '{n} matches in {s} sections',
    hint: 'F1 opens this help at any time.',
    keysIntro: 'Every command of the program with the keys it has now. Ctrl is Cmd on a Mac, Alt is Option. You can change any key in Configuration > Hotkeys...; this list follows your changes.',
    keysFoot: 'Also: Enter opens the folder, archive or file under the cursor, Backspace goes up, Tab switches the panel, the arrow keys, Home, End, PageUp and PageDown move the cursor, Esc closes dialogs and menus. Typing text starts the command line at the bottom.',
  },
  sections: [
    {
      id: 'start', t: 'Getting started',
      h: `<p>Alternate Commander is a file manager with <b>two panels</b>, in the manner of Total Commander. One panel is active (its path is highlighted); the other one is the target of copy and move. Everything can be done from the keyboard, and everything has a menu item or a button as well.</p>
<ul>
<li><kbd>Tab</kbd> switches the active panel. Arrow keys move the cursor, <kbd>Enter</kbd> opens a folder, an archive or a file, <kbd>Backspace</kbd> goes up one level.</li>
<li><kbd>F5</kbd> copies the selected files to the other panel, <kbd>F6</kbd> moves them, <kbd>F7</kbd> makes a folder, <kbd>F8</kbd> deletes, <kbd>F3</kbd> views, <kbd>F4</kbd> edits. These buttons are at the bottom of the window too.</li>
<li>The button at the top left of a panel opens the <b>drive list</b> (<kbd>Alt+F1</kbd> for the left, <kbd>Alt+F2</kbd> for the right panel): disks, standard folders, network drives, favourites and your connections to servers and clouds.</li>
<li>The <b>menu</b> opens with the mouse or with <kbd>F9</kbd> / <kbd>F10</kbd>. The last item, <b>About</b>, holds this help and the version / update window.</li>
</ul>
<p class="help-tip">New to the program? Read "Panels, tabs and navigation", "Selecting files" and "Copying, moving, renaming, deleting" first. The rest of the chapters describe the extra features one by one; use the search field to find a word.</p>
<p>The window below the panels shows the <b>command line</b>: type a command and press Enter to run it in the folder of the active panel; <code>cd folder</code> changes the folder of the active panel instead. <kbd>Ctrl+Enter</kbd> puts the name of the file under the cursor into the command line, <kbd>Ctrl+Shift+Enter</kbd> its full path.</p>`,
    },
    {
      id: 'panels', t: 'Panels, tabs and navigation',
      h: `<h3>Folders and the drive list</h3>
<p>The path of a panel is shown above its list; the line below the list shows the number and size of the selected and of all files. <kbd>Alt+F1</kbd> / <kbd>Alt+F2</kbd> open the drive list of the left / right panel. It contains: the local disks, mapped network drives (with the network path), the standard folders (Home, Desktop, Documents, Downloads ...), on Windows the installed <b>WSL</b> distributions, and below them your open and saved connections (NAS, SSH, FTP, WebDAV, Dropbox, Google Drive). On macOS the volumes under <code>/Volumes</code> (also network shares) are listed. A disk with a padlock is encrypted with BitLocker: a yellow one is locked, choose it and Windows asks for the password.</p>
<p>On Windows the list is short, as in Total Commander: the disks with the paired Local Network Drives, then <b>+ Computer</b> (the standard folders, WSL and your favorites), <b>* My Documents</b> and <b>\\ Network Neighborhood</b> (your connections to servers and clouds). The keys <kbd>+</kbd>, <kbd>*</kbd> and <kbd>\\</kbd> choose them, <kbd>Backspace</kbd> goes back.</p>
<h3>History and going back</h3>
<p><kbd>Alt+Left</kbd> and <kbd>Alt+Right</kbd> go back and forward in the history of the panel. <kbd>Ctrl+U</kbd> swaps the two panels; the Commands menu also has "Target=Source" which shows the same folder in the other panel.</p>
<h3>Tabs</h3>
<p>Each panel has its own tabs: <kbd>Ctrl+T</kbd> opens a new one (a copy of the current folder), <kbd>Ctrl+W</kbd> closes it, <kbd>Ctrl+Tab</kbd> / <kbd>Ctrl+Shift+Tab</kbd> move between them and <kbd>Ctrl+Up</kbd> opens the folder (or archive) under the cursor in a new tab. Tabs are remembered when you close the program.</p>
<h3>Sorting and views</h3>
<p>Click a column header, or press <kbd>Ctrl+F3</kbd> (name), <kbd>Ctrl+F4</kbd> (extension), <kbd>Ctrl+F5</kbd> (date), <kbd>Ctrl+F6</kbd> (size). The same key again reverses the order. <kbd>Ctrl+Shift+F4</kbd> switches the panel to <b>thumbnails</b> (pictures, video frames, PDF and documents); <kbd>Ctrl+Q</kbd> turns the other panel into a <b>quick view</b> of the file under the cursor. <kbd>Ctrl+R</kbd> reads the folder again.</p>
<h3>Directory hotlist</h3>
<p><kbd>Ctrl+D</kbd> opens your favourite folders. The current folder can be added to the list, including the current folder of a cloud drive, NAS, SSH, FTP or WebDAV server: choosing such a favourite reconnects if needed and goes straight there. Favourites of Total Commander are imported once from <code>wincmd.ini</code> if the program finds it.</p>
<h3>Drive and favorites bar</h3>
<p>Switch it on with <b>Show &gt; Drive / Favorites Bar</b>: a row of buttons appears above each panel with the disks, <b>..</b> (up), your home folder and your own favorites. <b>+</b> adds the folder that is open; give it a short button label (2-3 letters, for example UD), a description and a path. The path may use <code>~</code>, <code>$HOME</code>, <code>$NAME</code> or <code>%NAME%</code>; on Windows a network folder such as <code>\\\\server\\share</code> works too. Hold the mouse over a button to see the description and the path. The right mouse button adds, edits, removes and moves favorites. The same favorites are listed in the drive list. Every system keeps its own list, and the lists are part of Settings sync. Each favorite can have an icon: one of the built-in ones or your own picture (for example from the icon theme of Linux). The right mouse button also imports and exports the list as <code>drivefavorites.ini</code>.</p>
<h3>Width and one panel</h3>
<p>Drag the border between the panels to change their widths; a double click on it makes them equal. <b>Show > One Panel (Full Width)</b> (<kbd>Ctrl+Shift+P</kbd>) shows only the active panel, handy for thumbnails. <kbd>Tab</kbd> or the button <b>⇄</b> shows the other one. The hidden panel keeps its folder: it is still where <kbd>F5</kbd> and <kbd>F6</kbd> go, and you can change the path in the window that asks. Quick view shows both panels while it is on.</p>
<p>In the thumbnail view the slider at the bottom of the panel changes the size of the pictures (so does <kbd>Ctrl</kbd> + the mouse wheel); a double click on the slider puts the usual size back. Each panel keeps its own size.</p>`,
    },
    {
      id: 'select', t: 'Selecting files',
      h: `<p>Most commands work on the <b>selected</b> files, or on the file under the cursor when nothing is selected. Selected names are shown in a different colour.</p>
<ul>
<li><kbd>Insert</kbd> selects the file and moves down; <kbd>Space</kbd> selects it and stays (on a folder it also calculates the total size of its contents, shown in the Size column).</li>
<li><kbd>Num +</kbd> selects a group by a mask (<code>*.jpg</code>, <code>report*.*</code>), <kbd>Num -</kbd> unselects a group, <kbd>Num *</kbd> inverts the selection, <kbd>Ctrl+A</kbd> selects all, <kbd>Ctrl+Num -</kbd> unselects all.</li>
<li><kbd>Alt+Num +</kbd> selects all files with the same extension as the file under the cursor.</li>
<li>With the mouse: <kbd>Ctrl</kbd>+click adds or removes one file. With the keyboard: hold <kbd>Shift</kbd> while you move the cursor with the arrow keys.</li>
</ul>
<p>The <b>Mark</b> menu has the same commands, and also "Copy Selected Names To Clipboard" and "Copy Names With Path To Clipboard" (handy for pasting a file list into a message). <b>Compare Directories</b> (<kbd>Shift+F2</kbd>) selects, in both panels, the files that are missing in the other panel or are newer or different (two normal folders, not archives or servers).</p>`,
    },
    {
      id: 'ops', t: 'Copying, moving, renaming, deleting',
      h: `<ul>
<li><b>Copy / Move</b> (<kbd>F5</kbd> / <kbd>F6</kbd>): the dialog shows the target (the folder of the other panel); you can change it or give a new name. If a file already exists the program asks whether to overwrite it or skip the existing files. Folders are copied with everything inside.</li>
<li><b>Rename</b>: <kbd>F2</kbd> or <kbd>Shift+F6</kbd> asks for the new name of the file under the cursor. <b>Multi-Rename Tool</b> (<kbd>Ctrl+M</kbd>) renames many files by masks for the name and the extension (<code>[N]</code> name, <code>[C]</code> counter, <code>[YMD]</code> date, ranges of the old name), with search and replace, a preview and saved presets.</li>
<li><b>New folder</b>: <kbd>F7</kbd>. <b>Edit new file</b>: <kbd>Shift+F4</kbd>.</li>
<li><b>Delete</b>: <kbd>F8</kbd> or <kbd>Delete</kbd> moves the files to the Recycle Bin (Trash); <kbd>Shift+F8</kbd> or <kbd>Shift+Delete</kbd> deletes them permanently. On servers and in archives there is no Recycle Bin: the files are removed at once. On Dropbox deleted files are kept 30 days; on Google Drive they go to its Trash.</li>
<li><b>Properties</b> (<kbd>Alt+Enter</kbd>), <b>Calculate Occupied Space</b> (<kbd>Ctrl+L</kbd>) and <b>Change Attributes</b> are in the Files menu.</li>
</ul>
<h3>Progress, background and the queue</h3>
<p>Long jobs show a progress window with the file name, speed and a <b>Cancel</b> button. <b>Pause</b> stops it for a while. <b>Background</b> sends the job to the queue and gives the window back to you; in the copy dialog the same thing is the <b>F2 Queue</b> button (the job goes straight to the queue without a progress window); the queue window lists the waiting jobs, they run one after another, and you can reorder or cancel them. Copying between two remote disks (for example Dropbox to a NAS) goes through a temporary folder on this computer automatically.</p>
<p class="help-tip">To copy a file out of a server or an archive, open the target folder in the other panel and press <kbd>F5</kbd>. To copy into a server or an archive, open it in the other panel first.</p>`,
    },
    {
      id: 'archives', t: 'Archives',
      h: `<p>Archives open like folders: <kbd>Enter</kbd> on an archive shows its contents, <kbd>Backspace</kbd> at the top level leaves it. <kbd>F3</kbd> views a file inside, <kbd>F5</kbd> copies files out.</p>
<table>
<tr><th>Format</th><th>Browse and copy out</th><th>Change in place</th><th>Pack</th></tr>
<tr><td>zip</td><td>yes</td><td>yes (add, delete, rename, new folder, edit and save a file)</td><td>yes</td></tr>
<tr><td>7z, tar, tar.gz (tgz), tar.bz2, tar.xz, cab, gz, bz2, xz</td><td>yes</td><td>no (read-only)</td><td>7z, tar, tar.gz, tar.bz2, tar.xz, gz, bz2, xz</td></tr>
<tr><td>rar, lzh (lha)</td><td>yes</td><td>no</td><td>no (extract only)</td></tr>
</table>
<ul>
<li><kbd>Alt+F5</kbd> <b>packs</b> the selected files (choose the format and the name; progress and cancel as for copying). <kbd>Alt+F9</kbd> <b>unpacks</b> the selected archives, or only the selected files of an archive that is open.</li>
<li><kbd>Alt+Shift+F9</kbd> <b>tests</b> archives (checks that they are not damaged). Files menu: <b>Split File...</b> and <b>Combine Files...</b> (with the <code>.crc</code> file of Total Commander).</li>
<li>An archive on a server (NAS, SSH, FTP, WebDAV, cloud) opens read-only, and only the list of its files is fetched: zip, 7z, rar, tar and cab open quickly even when they are huge. What you view or copy out of it is fetched then. tar.gz, tar.bz2 and tar.xz have no list and are downloaded whole. Copying directly between two archives is not supported yet: use a folder in between.</li>
<li>An archive that is cut into parts (<code>name.7z.001</code>, <code>name.7z.002</code> ...; also zip and tar) opens with <kbd>Enter</kbd> on any part. All parts must be in the same folder on this computer.</li>
</ul>`,
    },
    {
      id: 'search', t: 'Finding files',
      h: `<p><b>Commands > Search...</b> (<kbd>Alt+F7</kbd>) opens the search window.</p>
<ul>
<li><b>Names:</b> several masks separated by <code>;</code> and exclusions after <code>|</code>, for example <code>*.js;*.ts|node_modules/</code>, or a regular expression. Search one or several folders, only the selected items, with a depth limit, and names inside zip files.</li>
<li><b>Text inside files:</b> whole words, case, regular expression, hex bytes, "not containing"; the encodings ANSI, DOS, UTF-8 and UTF-16 are tried; text inside docx, xlsx, pptx and OpenDocument files is found as well.</li>
<li><b>Filters:</b> date (between, newer or older than), size, attributes. <b>Duplicates:</b> files with the same name, the same size or the same content.</li>
<li>Double-click a result to go to the file; <b>Feed to listbox</b> shows all results as a list in a panel, where F3, F5, F8 and the other commands work on them.</li>
<li><b>Duplicates in a panel:</b> after "Feed to listbox" the files stand in groups (name - folder). <b>Mark all newest duplicates</b> marks in every group all files except the oldest one, <b>Mark all older duplicates</b> all files except the newest one, so one copy of every group always stays unmarked. <kbd>F8</kbd> then deletes the marked files.</li>
</ul>
<h3>File index (fast search)</h3>
<p>Configuration > <b>File index...</b> builds an index of the file names of the folders you choose (it runs in the background and is stored compressed in the program's data folder). With "Use the index" ticked, searches by name, size and date are instant when every searched folder lies inside an indexed folder; otherwise the normal search of the disk runs. Searching for text inside files always reads the files.</p>
<h3>Files on a server</h3>
<p>For a server that is open in a panel (Synology NAS, SSH, FTP, WebDAV, Dropbox, Google Drive) the same search window opens: press <kbd>Alt+F7</kbd> on its panel or use <b>Net > Server File Database...</b>. "Scan now" walks through the folders once and remembers names, sizes and dates; "Update" does it again. Then the search answers at once, with the name masks, search folders, depth, dates, sizes, the Directory and Hidden attributes, duplicates by name or size, saved searches and "Feed to listbox". Text inside files, zip contents and duplicates by contents are not available there. A word without <code>*</code> or <code>?</code> means "the name contains it"; a name with an extension (<code>103.jpg</code>) finds only exactly that name, <code>*103.jpg</code> every name that ends so. The database is a file on this computer. A network drive with a letter is indexed in Configuration > File index.</p>
<p>"Feed to listbox" in the database window puts all found files (up to 20,000) into the panel as one list. There they can be viewed, opened and copied to this computer with <kbd>F5</kbd> (files of the same name get a number). <kbd>Backspace</kbd> leaves the list.</p>`,
    },
    {
      id: 'viewer', t: 'Viewer, editor and quick view',
      h: `<h3>Viewer (F3)</h3>
<p>Shows the file under the cursor without opening another program: text with automatic detection of the encoding (UTF-8, UTF-16, Windows-1251, CP866 ...; the Encoding list at the top changes it), a hex dump, pictures, PDF, video and audio. <b>Documents</b> (docx, xlsx, pptx, OpenDocument, and old doc and rtf as plain text) are drawn by the program itself with headings, lists, tables and pictures, so Word or Office is not needed. Video and audio formats that the engine cannot play (HEVC, AVI, WMV, AC3, APE, WavPack, ALAC, AIFF ...) are converted on the fly by the bundled ffmpeg. In the viewer <kbd>F7</kbd> finds text, <kbd>N</kbd> and <kbd>P</kbd> show the next and the previous file of the folder, <kbd>Esc</kbd> closes it. It also works for files inside archives and on servers (the file is downloaded to a temporary place first).</p>
<h3>Editor (F4)</h3>
<p>A plain text editor that keeps the encoding, the BOM and the line endings of the file, with find and replace. It edits files inside zip archives and on NAS, SSH, FTP and WebDAV servers and saves them back. <kbd>Shift+F4</kbd> creates a new file. The font and tab settings are in Configuration > <b>Editor...</b>.</p>
<h3>Quick view (Ctrl+Q)</h3>
<p>The other panel shows a preview of the file under the cursor and follows the cursor while you move it. <kbd>Ctrl+Q</kbd> again brings the file list back.</p>
<p>Other ways to open a file: <kbd>Enter</kbd> runs it with the application that the operating system has for it; Files > <b>Open With Default Application</b> does the same for any file.</p>
<h3>HEIC pictures</h3>
<p>HEIC / HEIF photos are shown by the viewer, quick view and the thumbnail view. <b>Files > Convert HEIC / JPG...</b> turns the chosen HEIC files into JPG, and JPG or PNG files into HEIC; the quality can be chosen. The originals stay, existing files are not overwritten. It also works with pictures on a server (server panel or a list of files found on a server): the results go to this computer or to the server; for this the pictures are downloaded, converted on this computer and uploaded.</p>
<p>Enter and a double click show pictures (HEIC too), video, PDF, text and office documents in the built-in viewer. For the program of the system use Files > Open With Default Application; the setting "Enter and double click open ... in the built-in viewer" turns this off.</p>`,
    },
    {
      id: 'media', t: 'Music and video',
      h: `<h3>Music player</h3>
<p><kbd>Enter</kbd> on an audio file starts the player: a bar appears above the function key buttons and the music keeps playing while you browse. The other audio files of the folder form the queue. The bar has previous / play-pause / next, a seek slider, shuffle, repeat (off / all / one), volume and a button that closes the player.</p>
<ul>
<li>Shortcuts: <kbd>Ctrl+Space</kbd> (macOS: <kbd>Option+Space</kbd>) play / pause, <kbd>Ctrl+Shift+Right</kbd> / <kbd>Ctrl+Shift+Left</kbd> next / previous track. The media keys of the keyboard work too. The Commands menu has the same items.</li>
<li>mp3, FLAC, WAV, OGG, Opus, AAC and M4A play directly; APE, WavPack, ALAC, AIFF, WMA, DSD, AC3, DTS, MPC and others are decoded by the bundled ffmpeg.</li>
<li>Music of a NAS, SSH, FTP, WebDAV, Dropbox or Google Drive panel is streamed: it starts at once and you can jump anywhere in the track.</li>
</ul>
<h3>Chip music (ZX Spectrum, Atari ST, Amstrad)</h3>
<p>The same player plays modules for the AY-3-8910 / YM2149 sound chip: <b>PT3, PT2, PT1, STC, ST1, ST3, STP, SQT, ASC, PSC, PSM, FTC, GTR, AY, AYC, PSG, TSD, VTX and YM</b>. The chip is emulated; before the first sound the program prepares the whole track (about a second for a few minutes of music, "rendering..." in the title), then seeking works like for any other file. The title comes from the module.</p>
<h3>Video</h3>
<p><kbd>F3</kbd> or <kbd>Enter</kbd> on a video opens it in the viewer, with seeking, also from servers and clouds.</p>
<h3>Video from torrents</h3>
<p><kbd>Enter</kbd> on a <b>.torrent</b> file shows its files like a folder; a magnet link is opened with <b>Net &gt; Open Magnet Link...</b> <kbd>F3</kbd> or <kbd>Enter</kbd> on a film plays it while it is downloaded, and you can jump to any place; the line above the picture shows how much is here and how fast it comes. <kbd>F5</kbd> copies files out of the torrent, that is, downloads them.</p>
<p>While a file is played or copied, your computer takes part in the torrent: the others see its internet address, and parts that you already have are given to them (256 KB per second at most). Two minutes after the last reading it leaves them. What was downloaded for playing is kept in the temporary folder until you disconnect or close the program. Windows may ask once whether Commander may use the network. Open only torrents that you are allowed to download.</p>`,
    },
    {
      id: 'nas', t: 'Synology NAS',
      h: `<p><b>Net > Synology NAS...</b> (<kbd>Ctrl+F</kbd>) connects to the File Station of a Synology DiskStation and shows it as a disk.</p>
<ol>
<li>Address: the local address with the DSM port (for example <code>nas.local:5001</code> or <code>192.168.1.20:5000</code>) or a <b>QuickConnect</b> address (<code>https://id.region.quickconnect.to</code> or just the id). QuickConnect needs a few seconds to find the way to the NAS.</li>
<li>User and password; the code of the <b>2-step verification</b> if it is switched on for the account.</li>
<li>"Allow an untrusted certificate" is for a NAS with a self-signed certificate. "Remember the password" stores it encrypted by the operating system.</li>
<li><b>Connect</b>. The connection is saved in the list on the left of the window; double-click it next time.</li>
</ol>
<p>In the panel you can browse, copy both ways (with progress), create folders, rename, delete, view, edit and stream video and music. <b>Net > Disconnect</b> closes the connection; the drive list (<kbd>Alt+F1</kbd>) shows the open ones and lets you return to them.</p>
<p><b>macOS:</b> if copying from a NAS next to you is slow, check <b>System Settings > Privacy & Security > Local Network</b>: Commander must be on there. Without this permission the connection goes over the internet. The line above the panel shows the way: local network, direct over the internet or QuickConnect relay.</p>
<p>The box "Connect when the program starts and keep connected" in a connection window (it needs the saved login) connects that server after every start, checks now and then that it answers and connects it again after a break. A refused login or a NAS that wants a 2-step code is not tried again by itself; the drive list shows why. After a manual disconnect the server is left alone until you connect it again or restart the program. The top of a server has no ".." line: leave it through the drive list or Net > Disconnect.</p>`,
    },
    {
      id: 'ssh', t: 'SSH, SFTP and the console',
      h: `<p><b>Net > SSH server...</b> (<kbd>Ctrl+Shift+F</kbd>) connects with a password or a key file (OpenSSH, PEM; PuTTY keys of version 2 are converted).</p>
<ul>
<li><b>Open as:</b> "Disk" shows the file list of the server (SFTP), "Console" opens a real terminal first. <kbd>Ctrl+O</kbd> switches between them at any time; the console keeps its history.</li>
<li>In the <b>console</b> every key belongs to the server except <kbd>Ctrl+O</kbd>. Files copied with <kbd>F5</kbd> or dropped onto the console are uploaded into the folder the console is in now.</li>
<li><b>Host key:</b> the first time the program shows the fingerprint of the server and asks you to trust it; it is remembered, and a changed key is reported as a warning (it can mean an attack, or a reinstalled server).</li>
<li><b>Open in PuTTY</b> (Net menu or the button of the window) starts PuTTY with the same connection if PuTTY is installed.</li>
<li>Remote files can be viewed, edited, copied and dragged out of the panel to another application.</li>
</ul>
<h3>Import from WinSCP</h3>
<p><b>Net > Import from WinSCP...</b> reads the sessions of WinSCP (from the registry, or from a <code>WinSCP.ini</code> file that you choose) and creates connections: SFTP / SCP sessions become SSH connections (their key files are copied into the program's own protected folder), FTP and WebDAV sessions become FTP and WebDAV connections. Passwords are not imported: enter them at the first connection. S3 sessions are not supported.</p>`,
    },
    {
      id: 'ftp', t: 'FTP, FTPS and WebDAV',
      h: `<h3>FTP and FTPS</h3>
<p><b>Net > FTP / FTPS server...</b></p>
<table>
<tr><td>Host</td><td>the server name, optionally with a port: <code>ftp.example.com</code> or <code>ftp.example.com:2121</code></td></tr>
<tr><td>Security</td><td><b>Automatic</b> finds out by itself what the server can do. Without encryption it connects only in your own network. <b>FTP over TLS (explicit)</b> is the recommended one: port 21, the connection is upgraded to TLS. <b>Implicit TLS</b> is port 990. <b>Plain FTP</b> sends the password without encryption: use it only in a trusted network.</td></tr>
<tr><td>User, Password</td><td>or press <b>Anonymous login</b> (user <code>anonymous</code>, an e-mail style password).</td></tr>
<tr><td>Remote folder</td><td>optional: the folder to open first, for example <code>/public_html</code></td></tr>
<tr><td>Local folder</td><td>optional: the other panel goes to this folder when you connect.</td></tr>
<tr><td>Keep alive</td><td>optional: send a NOOP every N seconds so that a server with a short idle limit does not close the connection. (A connection that the server closed is opened again by itself.)</td></tr>
<tr><td>After login</td><td>optional FTP commands sent after the login, separated by <code>;</code></td></tr>
</table>
<p>"Allow an untrusted certificate" is for a server with a self-signed TLS certificate. The program uses the passive mode (the one that works through routers and firewalls).</p>
<h3>WebDAV</h3>
<p><b>Net > WebDAV server...</b> takes the full address of the WebDAV folder: Nextcloud / ownCloud <code>https://cloud.example.com/remote.php/dav/files/NAME/</code>, Synology, Apache, nginx, IIS, Box and others. The login may be Basic or Digest; an empty user connects without a login. A redirect to another server does not take your password along. The name or the number of the server is usually enough (<code>192.168.1.10</code>): the program finds the folder and writes the full address into the connection. Without encryption it does so only in your own network.</p>
<h3>QNAP, UGREEN</h3>
<p><b>Net > QNAP NAS...</b>, <b>Net > UGREEN NAS...</b> connect to these NAS through WebDAV. The window tells where to turn it on and keeps its own list of connections.</p>
<ul>
<li><b>QNAP:</b> turn on WebDAV in <b>Control Panel > Network & File Services > Win/MAC/NFS/WebDAV > WebDAV</b>.</li>
<li><b>UGREEN:</b> turn on WebDAV in <b>Control Panel > File Service > WebDAV</b>; 5006 (HTTPS), 5005 (HTTP).</li>
</ul>
<p>Use HTTPS. "Allow an untrusted certificate" is for the certificate that the NAS made itself: tick it only in your own network.</p>
<p>Both kinds work like the NAS and SSH panels: browse, copy both ways with progress, create, rename, delete, view, edit, and stream video and music with seeking. Notes: a server that gives no modification dates shows empty dates; names are expected in UTF-8; there are no file locks for WebDAV.</p>
<h3>Local Network Drive</h3>
<p>Opens a folder of another computer directly in a panel, without a server or a password. Both computers need Commander and must be in the same local network.</p>
<ul>
<li><b>On the computer with the files:</b> <b>Net > Create Local Network Drive...</b>, choose the folder and <b>Read only</b> or <b>Full access</b>.</li>
<li><b>On the other one:</b> <b>Net > Connect to Local Network Drive...</b>, choose the drive, <b>Pair and connect</b>. Both computers show a number: confirm on both only when it is the same. Later no question is asked, and the drive stands among the disks in the drive list (<kbd>Alt+F1</kbd> / <kbd>Alt+F2</kbd>).</li>
<li>The transfer is always encrypted. Deleted files go to the Trash of the computer that has the folder.</li>
<li>The drive is there only while Commander runs on that computer. <b>Remove</b> takes the access from a paired computer.</li>
<li>Not found? Enter the address by hand. Windows may ask about the firewall: allow private networks. On a Mac allow Commander in System Settings > Privacy & Security > Local Network.</li>
</ul>
<h3>Amazon S3 and compatible storage</h3>
<p><b>Net > Amazon S3...</b> opens the buckets as folders. Leave the address empty for Amazon; for another service enter its address: Backblaze B2 <code>https://s3.eu-central-003.backblazeb2.com</code>, Wasabi, Cloudflare R2, DigitalOcean Spaces, Yandex Object Storage, MinIO on your own server.</p>
<ul>
<li>The user is the access key ID, the password is the secret key. The region is found by itself in most cases.</li>
<li><b>Bucket:</b> needed when the key may not list all buckets; <code>bucket/folder</code> opens a folder of it.</li>
<li>S3 cannot rename: the program copies the files on the server and deletes the old ones, which takes a while for a big folder. Deleted files are gone unless the bucket keeps old versions. The service may charge for requests and traffic.</li>
</ul>`,
    },
    {
      id: 'cloud', t: 'Dropbox, Google Drive and OneDrive',
      h: `<p><b>Net > Dropbox...</b>, <b>Net > Google Drive...</b> and <b>Net > OneDrive...</b> show the cloud as an ordinary disk. No desktop client of these services is needed.</p>
<ol>
<li>Press the sign-in button: your browser opens and you sign in on the page of Dropbox, Google or Microsoft and press Allow. The password never goes to this program.</li>
<li>When the browser says that you are signed in, go back to the program; the files appear in the panel.</li>
<li>"Stay signed in on this computer" keeps a refresh token (encrypted by the operating system) so that next time <b>Connect</b> is enough. "Use a different account" signs in again.</li>
</ol>
<p>You can browse, copy both ways, create, rename, delete, view, edit and stream. Google's own documents (Docs, Sheets, Slides) are exported when you copy them. Dropbox keeps deleted files for 30 days; Google Drive and OneDrive move them to their recycle bin.</p>
<p class="help-warn">Dropbox, Google and Microsoft want every program to identify itself with its own app key. Normal builds contain it and you just sign in. If the window asks for an "App key", a "Client ID" or an "Application ID", press "Settings and setup help..." there: it explains in a few steps how to create a free key once in the console of the service (the same field is remembered for all accounts).</p>`,
    },
    {
      id: 'sync', t: 'Settings sync',
      h: `<p>Configuration > <b>Settings sync...</b> keeps your settings the same on all your computers. They are stored in one zip file, <code>/Commander/settings.zip</code>, in your Dropbox or Google Drive, or in a folder on this computer (a USB stick or a folder that another program synchronizes).</p>
<ul>
<li>What is synced: connections, favourites, search and rename presets, the language and the view settings. Newer changes of each setting win when two computers are merged.</li>
<li><b>Keep the settings there:</b> sync at the start of the program and after each change. <b>Sync now</b> merges once; <b>Retrieve settings</b> and <b>Save settings</b> force one direction (take the other computer's settings, or overwrite them with these).</li>
<li><b>Put passwords, logins and SSH key files into the zip:</b> without it only the connection names and addresses travel. With it, protect the zip with a password (AES-256, the same on every computer); without a password anyone who can open that place can read your passwords. A forgotten password cannot be recovered.</li>
</ul>
<p class="help-tip">Use an ASCII password without quotes and backslashes for the zip: it is passed to 7-Zip.</p>`,
    },
    {
      id: 'tools', t: 'Tools of the Files and Commands menus',
      h: `<ul>
<li><b>Compare Directories</b> (<kbd>Shift+F2</kbd>): selects what is different between the two panels. <b>Synchronize Dirs...</b> (Commands menu) lists the differences of the two folders with their subfolders and copies the files that are missing or newer, in the direction you choose. Both tools need two normal folders.</li>
<li><b>Compare By Content...</b> (Files menu): two files side by side, with the differences marked.</li>
<li><b>Multi-Rename Tool</b> (<kbd>Ctrl+M</kbd>), <b>Change Attributes</b> (read-only, hidden, system, archive, dates, also in subfolders), <b>Properties</b> (<kbd>Alt+Enter</kbd>), <b>Calculate Occupied Space</b> (<kbd>Ctrl+L</kbd>).</li>
<li><b>Edit Comment</b> (<kbd>Ctrl+Z</kbd>): a description of a file, stored in <code>descript.ion</code> like in Total Commander and shown in the panel.</li>
<li><b>Create Checksum File(s)...</b> and <b>Verify Checksums...</b>: MD5, SHA-1, SHA-256 and others; a progress window and a list of damaged or missing files.</li>
<li><b>Split File...</b> / <b>Combine Files...</b>: cut a large file into parts of a chosen size and join them again (a <code>.crc</code> file keeps the order and the check sums).</li>
<li><b>Encode / Decode File (MIME, UUE)</b>: turn a binary file into text for e-mail and back.</li>
<li><b>Autostart Programs...</b> (Commands menu): shows what starts together with the computer (startup programs), in the manner of Sysinternals Autoruns.</li>
<li><b>Disk Usage Map...</b> (Commands menu): what a disk is full of. Tick one or several disks (or type a folder) and press <b>Scan</b>. Every file is a tile as big as the space it takes, the colour tells the kind: video, pictures, music, archives, programs, documents. Point at a tile to see its name, size and date; a double click opens the folder larger, <kbd>Backspace</kbd> goes back. A click on a kind picks it out. On the right are the biggest files: <kbd>Enter</kbd> goes to the file in the panel, <kbd>F3</kbd> views it, <kbd>Delete</kbd> deletes it.</li>
<li><b>People...</b> (Commands menu): who is on your photos. Allow it first in Configuration > <b>AI</b> (its files are downloaded once from altcom.cc). Add folders with photos and press <b>Update now</b>; press it again when there are new photos. Every card is one person: <kbd>F2</kbd> gives a name, <kbd>Enter</kbd> shows the photos of this person in the panel, <kbd>Insert</kbd> marks cards and <b>Same person</b> joins them. Click the faces that are wrong and press <b>Not this person</b> or <b>This is...</b>; <kbd>Ctrl+Z</kbd> takes back the last step. Find Files has the field <b>Person</b> as soon as somebody has a name. The recognition makes mistakes, most of all with children and relatives. Photos, faces and names stay on this computer; <b>Delete all data...</b> on the page AI removes everything except the photos.</li>
</ul>`,
    },
    {
      id: 'extras', t: 'More features',
      h: `<ul>
<li><b>Other emulators (plugins):</b> <kbd>Enter</kbd> on a game file (<code>.nes .sfc .gb .gba .md .gen .sms .a26 .atr .xex .st .d64 .prg .adf .dsk .ssd .mx1 .trd .scl .tap .tzx .z80 .sna .nex</code> and others) or on a DOS program (<code>.exe .com</code>) starts it in its emulator: NES, SNES, Game Boy, Sega, Atari, Atari ST, Commodore 64, Amiga, Amstrad CPC, Apple II, BBC Micro, MSX, ZX Spectrum, ZX Spectrum Next, DOSBox. When the emulator is not installed yet, the program says that the file cannot be opened and offers to download the emulator; after that the file starts at once. Files > <b>Run in Emulator...</b> is for zip files (arcade machines, DOS games) and for a folder with a DOS game; Configuration > <b>Emulators...</b> has the list of all emulators: tick the ones you want and press Download; they are also updated and removed there.</li>
<li><b>Amiga without a Kickstart file of your own:</b> the window before the start offers the system ROM: KickSlopStart (free, for the Amiga 500), AROS (free) or a Kickstart file of your own. When a game does not run, try another one.</li>
<li><b>Phones on a USB cable (Windows, macOS, Linux):</b> unlock the phone, choose "File transfer" for USB on it and pick it in the drive list (<kbd>Alt+F1</kbd> / <kbd>Alt+F2</kbd>). Files are copied both ways, renamed and deleted as on a disk. On Linux this needs GVfs, which most desktops have.</li>
<li><b>WSL as a disk:</b> the installed Linux distributions appear in the drive list as "WSL: name"; any <code>\\\\wsl$\\name\\...</code> path is an ordinary folder.</li>
<li><b>Drag and drop:</b> drag files out of a panel into another application (from remote disks they are downloaded first). Files dropped onto the SSH console are uploaded to its current folder.</li>
<li><b>Toolbar:</b> the row of buttons below the menu can be shown or hidden in Configuration > Show toolbar.</li>
<li><b>Dialogs in their own windows:</b> like in Total Commander a dialog can be moved out of the main window. This can be switched off in Configuration > Display.</li>
<li><b>Interface languages:</b> English, Russian, Ukrainian, Belarusian, Polish, Portuguese, Spanish, German and Italian (Configuration > Language...). Menus, dialogs, buttons and this help follow the language; file names are never translated.</li>
</ul>`,
    },
    {
      id: 'keys', t: 'Keyboard shortcuts',
      h: '',
    },
    {
      id: 'config', t: 'Configuration and updates',
      h: `<ul>
<li><b>Configuration...</b> has the groups of options (display, panels, file operations and others). <b>Hotkeys...</b> lets you give every command other keys, <b>Editor...</b> sets the editor, <b>Language...</b> changes the language (the program restarts its window). <b>Dark Mode</b> (Configuration menu, or Configuration > Display) is On, Off or System, which follows the setting of the operating system.</li>
<li><b>Check for Updates...</b>: the program also looks for a new version a few seconds after it starts and offers to install it. On Windows the new portable program replaces the old file after its SHA-256 is checked; on Linux the new AppImage does the same; on a Mac the one-line installer runs inside the program. You can skip a version.</li>
<li><b>File index...</b> and <b>Settings sync...</b> are described in their own chapters.</li>
<li><b>About</b> > <b>About Alternate Commander...</b> shows your version and the news of the last release. There is a <b>Developer mode</b> switch: it opens a window with a detailed log of syncing, updates and archive work, which helps when you report a problem.</li>
</ul>
<p>The settings, favourites and saved connections are kept in the data folder of the program (named <code>Commander</code> in the application data folder of your user). The portable Windows program keeps them next to itself in <code>Commander-data</code>. Configuration > <b>Program folder</b> shows where they are; there you move the program to another folder, together with all its data. (On a Mac the program itself stays, only the data go.) Saved passwords are stored encrypted, see "Passwords, privacy and security".</p>`,
    },
    {
      id: 'platforms', t: 'Windows, macOS and Linux',
      h: `<h3>Windows</h3>
<p>Windows 10 / 11, 64-bit. The portable program needs no installation. The builds are not code-signed yet, so SmartScreen may warn you the first time: choose <b>More info</b> and <b>Run anyway</b>. Install with Scoop: <code>scoop bucket add powervac https://github.com/powervac/scoop-bucket</code> and <code>scoop install alternate-commander</code>.</p>
<h3>macOS</h3>
<p>Apple Silicon and Intel. Easiest: <code>curl -fsSL https://altcom.cc/install-mac.sh | bash</code> in Terminal (it also avoids the "damaged" message of unsigned apps) or <code>brew install --cask powervac/tap/alternate-commander</code>. If macOS says the app is damaged: <code>xattr -cr /Applications/Commander.app</code>.</p>
<ul>
<li><b>Ctrl is Cmd and Alt is Option</b> in all shortcuts of this help, except <kbd>Ctrl+Q</kbd> (quick view) and the keys of the SSH console, which stay Ctrl. <kbd>Cmd+A</kbd> selects all files, <kbd>Cmd+W</kbd> closes a tab, <kbd>Cmd+M</kbd> is the multi-rename tool, <kbd>Cmd+Q</kbd> quits.</li>
<li>The F keys need <kbd>Fn</kbd>, or switch on "Use F1, F2 etc. keys as standard function keys" in System Settings > Keyboard. The buttons at the bottom of the window and the menus do the same.</li>
<li>The first time the program reads Documents, Downloads or Desktop, macOS asks for permission. Network shares are in the drive list under <code>/Volumes</code>.</li>
</ul>
<h3>Linux</h3>
<p>x86_64. <code>curl -fsSL https://altcom.cc/install-linux.sh | bash</code> installs the program into <code>~/Applications</code> and adds it to the application menu; or download the AppImage and run <code>chmod +x</code> on it. If the system has no keyring, saved passwords are protected by a key file of the program instead.</p>`,
    },
    {
      id: 'security', t: 'Passwords, privacy and security',
      h: `<ul>
<li><b>Saved passwords</b> are optional ("Remember the password") and stored encrypted with the operating system (Windows DPAPI, macOS Keychain, the keyring of Linux). They are sent only to the server you connect to.</li>
<li><b>Cloud sign-in</b> happens in your browser; the program only keeps a refresh token. Your files go directly between this computer and the service, never through a server of this program.</li>
<li><b>SSH</b> trusts a host key the first time and warns when it changes. <b>FTPS</b> and <b>HTTPS</b> check the certificate of the server; "Allow an untrusted certificate" turns that check off for one connection, use it only for a server you know.</li>
<li><b>Plain FTP</b> and <b>http://</b> WebDAV addresses send the password without encryption.</li>
<li>The streaming of media from servers listens only on this computer (127.0.0.1) and needs a random key made at each start.</li>
<li>The program checks for updates on <code>altcom.cc</code> and downloads only files whose SHA-256 matches.</li>
<li>Settings sync with passwords: use the zip password (see "Settings sync").</li>
</ul>`,
    },
    {
      id: 'trouble', t: 'Troubleshooting and questions',
      h: `<h3>I cannot connect to my NAS, SSH, FTP or WebDAV server</h3>
<p>Read the message in the connection window, it names the usual causes. "Connection refused" means a wrong port or a stopped service, "did not answer in time" a firewall or a wrong address, "Login failed" a wrong user or password. "The server certificate is not trusted": the server uses a self-signed certificate; tick "Allow an untrusted certificate" if you trust it. For QuickConnect give it a few seconds; if it keeps failing, try the local address with the port.</p>
<h3>An FTP connection works for the list but fails on files</h3>
<p>The program uses the passive mode; a firewall that blocks the ports of passive data connections stops the transfer. Try "Plain FTP" once to see whether TLS is the cause, or ask the administrator to open the passive port range.</p>
<h3>A video or a song does not play</h3>
<p>Formats that the engine does not know are converted by the bundled ffmpeg; if the file is damaged or uses a very rare codec the viewer says so. On a slow computer give a big video a moment to start.</p>
<h3>The keys do not work on macOS</h3>
<p>See "Windows, macOS and Linux": the F keys need Fn, and Ctrl in this help means Cmd.</p>
<h3>The language of the program is wrong</h3>
<p>Configuration > Language... If Settings sync is on, the language of the other computer may be taken over: change it once more.</p>
<h3>A window of a dialog is gone or on a wrong screen</h3>
<p>Dialogs are separate windows; close the dialog with Esc and open it again, or switch the setting off in Configuration > Display.</p>
<h3>Reporting a problem or asking for a feature</h3>
<p>Use the form on <a href="#" data-u="https://altcom.cc/#requests">altcom.cc</a> or open an issue on <a href="#" data-u="https://github.com/powervac/Alternate-Total-Commander/issues">GitHub</a>. Switch on the <b>Developer mode</b> in About, repeat the problem and add the lines of the log window to your report.</p>`,
    },
    {
      id: 'about', t: 'About the program',
      h: `<p><b>Alternate Commander</b> is a free, open-source two-panel file manager for Windows, macOS and Linux, in the manner of Total Commander. It is an independent project and is not affiliated with Total Commander or Ghisler Software.</p>
<ul>
<li>Website: <a href="#" data-u="https://altcom.cc">altcom.cc</a>; news of every version: <a href="#" data-u="https://altcom.cc/changelog.html">changelog</a>.</li>
<li>Source code and issues: <a href="#" data-u="https://github.com/powervac/Alternate-Total-Commander">github.com/powervac/Alternate-Total-Commander</a> (MIT license).</li>
<li>Made with Electron. Third-party parts: ffmpeg and 7-Zip for conversion and archives, xterm.js for the SSH console, ssh2 and basic-ftp for the connections, and the font Inter. The full list is in the README of the project.</li>
</ul>
<p>Your version and the update check are in <b>About > About Alternate Commander...</b>.</p>`,
    },
  ],
};
