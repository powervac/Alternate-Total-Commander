'use strict';
// Interface languages. The program text is English in the code; the visible strings are translated here by an exact match
// (menus, dialogs, buttons, labels, tooltips). File names and other data are never translated. Columns of R:
//   en | ru | uk | be | pl | pt | es | de
// Messages with numbers or file names (some errors, progress texts) stay in English.
const LANGS = [['en', 'English'], ['ru', 'Русский'], ['pl', 'Polski'], ['pt', 'Português'], ['es', 'Español'], ['de', 'Deutsch'], ['it', 'Italiano'], ['be', 'Беларуская'], ['uk', 'Українська']];
const I18N_COLS = ['ru', 'uk', 'be', 'pl', 'pt', 'es', 'de', 'it'];
const I18N_ROWS = [
  ['Connect when the program starts and keep connected', 'Подключать при запуске программы и поддерживать связь', 'Під\'єднувати під час запуску програми та підтримувати зв\'язок', 'Падключаць пры запуску праграмы і падтрымліваць сувязь', 'Połącz przy starcie programu i utrzymuj połączenie', 'Conectar ao iniciar o programa e manter a conexão', 'Conectar al iniciar el programa y mantener la conexión', 'Beim Programmstart verbinden und verbunden bleiben'],
  ['Enter and double click open pictures, video, PDF and text in the built-in viewer', 'Enter и двойной щелчок открывают картинки, видео, PDF и текст во встроенном просмотрщике', 'Enter і подвійне клацання відкривають зображення, відео, PDF і текст у вбудованому переглядачі', 'Enter і двайны пстрык адкрываюць выявы, відэа, PDF і тэкст ва ўбудаваным праглядальніку', 'Enter i dwukrotne kliknięcie otwierają obrazy, wideo, PDF i tekst we wbudowanej przeglądarce', 'Enter e clique duplo abrem imagens, vídeo, PDF e texto no visualizador interno', 'Enter y doble clic abren imágenes, vídeo, PDF y texto en el visor integrado', 'Enter und Doppelklick öffnen Bilder, Video, PDF und Text im eingebauten Betrachter'],
  // ---- pictures and the server file database
  ['Server File Database...', 'База файлов сервера...', 'База файлів сервера...', 'База файлаў сервера...', 'Baza plików serwera...', 'Banco de arquivos do servidor...', 'Base de archivos del servidor...', 'Dateidatenbank des Servers...'],
  ['Server File Database', 'База файлов сервера', 'База файлів сервера', 'База файлаў сервера', 'Baza plików serwera', 'Banco de arquivos do servidor', 'Base de archivos del servidor', 'Dateidatenbank des Servers'],
  ['Folder to scan:', 'Папка для сканирования:', 'Тека для сканування:', 'Тэчка для сканавання:', 'Folder do skanowania:', 'Pasta a examinar:', 'Carpeta a examinar:', 'Zu durchsuchender Ordner:'],
  ['Scan now', 'Сканировать', 'Сканувати', 'Сканаваць', 'Skanuj', 'Examinar', 'Examinar', 'Jetzt einlesen'],
  ['Delete the database', 'Удалить базу', 'Видалити базу', 'Выдаліць базу', 'Usuń bazę', 'Excluir o banco', 'Borrar la base', 'Datenbank löschen'],
  ['There is no database of this server yet: press Scan now. A big server takes a while; it is needed only once.', 'Базы этого сервера ещё нет: нажмите «Сканировать». Для большого сервера это займёт время, но нужно один раз.', 'Бази цього сервера ще немає: натисніть «Сканувати». Для великого сервера це займе час, але потрібно один раз.', 'Базы гэтага сервера яшчэ няма: націсніце «Сканаваць». Для вялікага сервера гэта зойме час, але трэба адзін раз.', 'Nie ma jeszcze bazy tego serwera: naciśnij „Skanuj”. Duży serwer wymaga czasu; robi się to raz.', 'Ainda não há banco deste servidor: pressione Examinar. Um servidor grande demora; só é preciso uma vez.', 'Todavía no hay base de este servidor: pulse Examinar. Un servidor grande tarda; solo hace falta una vez.', 'Für diesen Server gibt es noch keine Datenbank: Jetzt einlesen drücken. Ein großer Server dauert etwas; nötig ist es nur einmal.'],
  ['Scanning ...', 'Сканирование...', 'Сканування...', 'Сканаванне...', 'Skanowanie...', 'Examinando...', 'Examinando...', 'Wird eingelesen ...'],
  ['Convert HEIC / JPG...', 'Конвертировать HEIC / JPG...', 'Конвертувати HEIC / JPG...', 'Канвертаваць HEIC / JPG...', 'Konwertuj HEIC / JPG...', 'Converter HEIC / JPG...', 'Convertir HEIC / JPG...', 'HEIC / JPG umwandeln...'],
  ['Convert pictures', 'Конвертация картинок', 'Конвертація зображень', 'Канвертацыя выяў', 'Konwersja obrazów', 'Converter imagens', 'Convertir imágenes', 'Bilder umwandeln'],
  ['Converting', 'Конвертация', 'Конвертація', 'Канвертацыя', 'Konwersja', 'Convertendo', 'Convirtiendo', 'Umwandlung'],
  ['Convert', 'Конвертировать', 'Конвертувати', 'Канвертаваць', 'Konwertuj', 'Converter', 'Convertir', 'Umwandeln'],
  ['Quality (1-100):', 'Качество (1-100):', 'Якість (1-100):', 'Якасць (1-100):', 'Jakość (1-100):', 'Qualidade (1-100):', 'Calidad (1-100):', 'Qualität (1-100):'],
  ['The originals stay. Existing files are not overwritten.', 'Исходные файлы остаются. Существующие файлы не перезаписываются.', 'Вихідні файли залишаються. Наявні файли не перезаписуються.', 'Зыходныя файлы застаюцца. Наяўныя файлы не перазапісваюцца.', 'Oryginały zostają. Istniejące pliki nie są nadpisywane.', 'Os originais ficam. Arquivos existentes não são substituídos.', 'Los originales se conservan. No se sobrescriben archivos existentes.', 'Die Originale bleiben. Vorhandene Dateien werden nicht überschrieben.'],
  ['Select (or put the cursor on) HEIC, JPG or PNG files.', 'Выделите файлы HEIC, JPG или PNG (или поставьте на них курсор).', 'Виділіть файли HEIC, JPG або PNG (або поставте на них курсор).', 'Вылучыце файлы HEIC, JPG або PNG (ці пастаўце на іх курсор).', 'Zaznacz pliki HEIC, JPG lub PNG (albo ustaw na nich kursor).', 'Selecione arquivos HEIC, JPG ou PNG (ou ponha o cursor neles).', 'Seleccione archivos HEIC, JPG o PNG (o ponga el cursor en ellos).', 'HEIC-, JPG- oder PNG-Dateien markieren (oder den Cursor darauf setzen).'],
  ['Thumbnail size', 'Размер миниатюр', 'Розмір мініатюр', 'Памер мініяцюр', 'Rozmiar miniatur', 'Tamanho das miniaturas', 'Tamaño de las miniaturas', 'Größe der Vorschaubilder'],
  // ---- the layout of the panels
  ['One Panel (Full Width)', 'Одна панель (во всю ширину)', 'Одна панель (на всю ширину)', 'Адна панэль (на ўсю шырыню)', 'Jeden panel (cała szerokość)', 'Um painel (largura total)', 'Un panel (ancho completo)', 'Ein Panel (volle Breite)'],
  ['One panel (full width)', 'Одна панель (во всю ширину)', 'Одна панель (на всю ширину)', 'Адна панэль (на ўсю шырыню)', 'Jeden panel (cała szerokość)', 'Um painel (largura total)', 'Un panel (ancho completo)', 'Ein Panel (volle Breite)'],
  // ---- QNAP and UGREEN through WebDAV
  ['First turn on WebDAV on the QNAP: Control Panel > Network & File Services > Win/MAC/NFS/WebDAV > WebDAV. Enter the address with the WebDAV port set there. The certificate that the NAS made itself needs "Allow an untrusted certificate": tick it only in your own network.', 'Сначала включите WebDAV на QNAP: Control Panel > Network & File Services > Win/MAC/NFS/WebDAV > WebDAV. Введите адрес с портом WebDAV, который задан там. Для сертификата, который NAS выпустил сам, нужна галочка «Разрешить недоверенный сертификат»: ставьте её только в своей сети.', 'Спочатку увімкніть WebDAV на QNAP: Control Panel > Network & File Services > Win/MAC/NFS/WebDAV > WebDAV. Введіть адресу з портом WebDAV, заданим там. Для сертифіката, який NAS створив сам, потрібен прапорець «Дозволити недовірений сертифікат»: ставте його лише у своїй мережі.', 'Спачатку ўключыце WebDAV на QNAP: Control Panel > Network & File Services > Win/MAC/NFS/WebDAV > WebDAV. Увядзіце адрас з портам WebDAV, зададзеным там. Для сертыфіката, які NAS выпусціў сам, патрэбна галачка «Дазволіць недаверлівы сертыфікат»: стаўце яе толькі ў сваёй сетцы.', 'Najpierw włącz WebDAV na QNAP: Control Panel > Network & File Services > Win/MAC/NFS/WebDAV > WebDAV. Wpisz adres z ustawionym tam portem WebDAV. Certyfikat utworzony przez sam NAS wymaga zaznaczenia opcji zezwalającej na niezaufany certyfikat: zaznaczaj ją tylko we własnej sieci.', 'Primeiro ative o WebDAV no QNAP: Control Panel > Network & File Services > Win/MAC/NFS/WebDAV > WebDAV. Digite o endereço com a porta WebDAV definida ali. O certificado criado pelo próprio NAS exige a opção de permitir certificado não confiável: marque-a somente na sua própria rede.', 'Primero active WebDAV en el QNAP: Control Panel > Network & File Services > Win/MAC/NFS/WebDAV > WebDAV. Escriba la dirección con el puerto WebDAV configurado allí. El certificado creado por el propio NAS requiere permitir un certificado no fiable: márquelo solo en su propia red.', 'Schalten Sie zuerst WebDAV auf dem QNAP ein: Control Panel > Network & File Services > Win/MAC/NFS/WebDAV > WebDAV. Geben Sie die Adresse mit dem dort eingestellten WebDAV-Port ein. Das vom NAS selbst erstellte Zertifikat braucht die Option für nicht vertrauenswürdige Zertifikate: nur im eigenen Netz ankreuzen.'],
  ['First turn on WebDAV on the UGREEN: Control Panel > File Service > WebDAV. The usual ports are 5006 (HTTPS) and 5005 (HTTP, the password is not encrypted). The certificate that the NAS made itself needs "Allow an untrusted certificate": tick it only in your own network.', 'Сначала включите WebDAV на UGREEN: Control Panel > File Service > WebDAV. Обычные порты: 5006 (HTTPS) и 5005 (HTTP, пароль не шифруется). Для сертификата, который NAS выпустил сам, нужна галочка «Разрешить недоверенный сертификат»: ставьте её только в своей сети.', 'Спочатку увімкніть WebDAV на UGREEN: Control Panel > File Service > WebDAV. Звичайні порти: 5006 (HTTPS) і 5005 (HTTP, пароль не шифрується). Для сертифіката, який NAS створив сам, потрібен прапорець «Дозволити недовірений сертифікат»: ставте його лише у своїй мережі.', 'Спачатку ўключыце WebDAV на UGREEN: Control Panel > File Service > WebDAV. Звычайныя парты: 5006 (HTTPS) і 5005 (HTTP, пароль не шыфруецца). Для сертыфіката, які NAS выпусціў сам, патрэбна галачка «Дазволіць недаверлівы сертыфікат»: стаўце яе толькі ў сваёй сетцы.', 'Najpierw włącz WebDAV na UGREEN: Control Panel > File Service > WebDAV. Zwykłe porty to 5006 (HTTPS) i 5005 (HTTP, hasło nie jest szyfrowane). Certyfikat utworzony przez sam NAS wymaga zaznaczenia opcji zezwalającej na niezaufany certyfikat: zaznaczaj ją tylko we własnej sieci.', 'Primeiro ative o WebDAV no UGREEN: Control Panel > File Service > WebDAV. As portas usuais são 5006 (HTTPS) e 5005 (HTTP, a senha não é criptografada). O certificado criado pelo próprio NAS exige a opção de permitir certificado não confiável: marque-a somente na sua própria rede.', 'Primero active WebDAV en el UGREEN: Control Panel > File Service > WebDAV. Los puertos habituales son 5006 (HTTPS) y 5005 (HTTP, la contraseña no se cifra). El certificado creado por el propio NAS requiere permitir un certificado no fiable: márquelo solo en su propia red.', 'Schalten Sie zuerst WebDAV auf dem UGREEN ein: Control Panel > File Service > WebDAV. Üblich sind die Ports 5006 (HTTPS) und 5005 (HTTP, das Kennwort wird nicht verschlüsselt). Das vom NAS selbst erstellte Zertifikat braucht die Option für nicht vertrauenswürdige Zertifikate: nur im eigenen Netz ankreuzen.'],
  // ---- favorites: icons and .ini
  ['Import from .ini...', 'Импорт из .ini...', 'Імпорт з .ini...', 'Імпарт з .ini...', 'Importuj z .ini...', 'Importar de .ini...', 'Importar de .ini...', 'Aus .ini importieren...'],
  ['Export to .ini...', 'Экспорт в .ini...', 'Експорт в .ini...', 'Экспарт у .ini...', 'Eksportuj do .ini...', 'Exportar para .ini...', 'Exportar a .ini...', 'Als .ini exportieren...'],
  ['Icon:', 'Значок:', 'Значок:', 'Значок:', 'Ikona:', 'Ícone:', 'Icono:', 'Symbol:'],
  ['No icon', 'Без значка', 'Без значка', 'Без значка', 'Bez ikony', 'Sem ícone', 'Sin icono', 'Kein Symbol'],
  ['Image file...', 'Файл картинки...', 'Файл зображення...', 'Файл выявы...', 'Plik obrazu...', 'Arquivo de imagem...', 'Archivo de imagen...', 'Bilddatei...'],
  ['Own picture', 'Своя картинка', 'Власне зображення', 'Свая выява', 'Własny obraz', 'Imagem própria', 'Imagen propia', 'Eigenes Bild'],
  ['With an icon the label may stay empty.', 'Если выбран значок, метку можно оставить пустой.', 'Якщо вибрано значок, мітку можна залишити порожньою.', 'Калі выбраны значок, пазнаку можна пакінуць пустой.', 'Przy ikonie etykieta może pozostać pusta.', 'Com um ícone, o rótulo pode ficar vazio.', 'Con un icono, la etiqueta puede quedar vacía.', 'Mit einem Symbol darf die Beschriftung leer bleiben.'],
  ['Add to the list', 'Добавить к списку', 'Додати до списку', 'Дадаць да спіса', 'Dodaj do listy', 'Adicionar à lista', 'Añadir a la lista', 'Zur Liste hinzufügen'],
  ['Replace the list', 'Заменить список', 'Замінити список', 'Замяніць спіс', 'Zastąp listę', 'Substituir a lista', 'Sustituir la lista', 'Liste ersetzen'],
  ['Import favorites', 'Импорт избранного', 'Імпорт обраного', 'Імпарт абранага', 'Import ulubionych', 'Importar favoritos', 'Importar favoritos', 'Favoriten importieren'],
  // ---- dark mode
  ['Dark mode', 'Тёмная тема', 'Темна тема', 'Цёмная тэма', 'Tryb ciemny', 'Modo escuro', 'Modo oscuro', 'Dunkelmodus'],
  ['Dark mode: On', 'Тёмная тема: вкл.', 'Темна тема: увімк.', 'Цёмная тэма: укл.', 'Tryb ciemny: włączony', 'Modo escuro: ligado', 'Modo oscuro: activado', 'Dunkelmodus: ein'],
  ['Dark mode: Off', 'Тёмная тема: выкл.', 'Темна тема: вимк.', 'Цёмная тэма: выкл.', 'Tryb ciemny: wyłączony', 'Modo escuro: desligado', 'Modo oscuro: desactivado', 'Dunkelmodus: aus'],
  ['Dark mode: System', 'Тёмная тема: как в системе', 'Темна тема: як у системі', 'Цёмная тэма: як у сістэме', 'Tryb ciemny: jak w systemie', 'Modo escuro: do sistema', 'Modo oscuro: del sistema', 'Dunkelmodus: wie das System'],
  ['On', 'Вкл.', 'Увімк.', 'Укл.', 'Włączony', 'Ligado', 'Activado', 'Ein'],
  ['Off', 'Выкл.', 'Вимк.', 'Выкл.', 'Wyłączony', 'Desligado', 'Desactivado', 'Aus'],
  // ---- drive / favorites bar
  ['Drive / Favorites Bar', 'Панель дисков и избранного', 'Панель дисків і обраного', 'Панэль дыскаў і абранага', 'Pasek dysków i ulubionych', 'Barra de discos e favoritos', 'Barra de unidades y favoritos', 'Laufwerks- und Favoritenleiste'],
  ['Add favorite...', 'Добавить в избранное...', 'Додати в обране...', 'Дадаць у абранае...', 'Dodaj do ulubionych...', 'Adicionar favorito...', 'Añadir favorito...', 'Favorit hinzufügen...'],
  ['Edit favorite...', 'Изменить избранное...', 'Змінити обране...', 'Змяніць абранае...', 'Edytuj ulubiony...', 'Editar favorito...', 'Editar favorito...', 'Favorit bearbeiten...'],
  ['Remove favorite', 'Удалить из избранного', 'Видалити з обраного', 'Выдаліць з абранага', 'Usuń z ulubionych', 'Remover favorito', 'Quitar favorito', 'Favorit entfernen'],
  ['Move left', 'Переместить влево', 'Перемістити вліво', 'Перамясціць улева', 'Przesuń w lewo', 'Mover para a esquerda', 'Mover a la izquierda', 'Nach links'],
  ['Move right', 'Переместить вправо', 'Перемістити вправо', 'Перамясціць управа', 'Przesuń w prawo', 'Mover para a direita', 'Mover a la derecha', 'Nach rechts'],
  ['Hide this bar', 'Скрыть эту панель', 'Сховати цю панель', 'Схаваць гэтую панэль', 'Ukryj ten pasek', 'Ocultar esta barra', 'Ocultar esta barra', 'Diese Leiste ausblenden'],
  ['Add favorite', 'Новое избранное', 'Нове обране', 'Новае абранае', 'Nowy ulubiony', 'Adicionar favorito', 'Añadir favorito', 'Favorit hinzufügen'],
  ['Edit favorite', 'Изменить избранное', 'Змінити обране', 'Змяніць абранае', 'Edytuj ulubiony', 'Editar favorito', 'Editar favorito', 'Favorit bearbeiten'],
  ['Button label:', 'Метка кнопки:', 'Мітка кнопки:', 'Пазнака кнопкі:', 'Etykieta przycisku:', 'Rótulo do botão:', 'Etiqueta del botón:', 'Beschriftung:'],
  ['Description:', 'Описание:', 'Опис:', 'Апісанне:', 'Opis:', 'Descrição:', 'Descripción:', 'Beschreibung:'],
  ['Folder:', 'Папка:', 'Тека:', 'Папка:', 'Folder:', 'Pasta:', 'Carpeta:', 'Ordner:'],
  ['Favorites', 'Избранное', 'Обране', 'Абранае', 'Ulubione', 'Favoritos', 'Favoritos', 'Favoriten'],
  ['Up one level', 'На уровень выше', 'На рівень вище', 'На ўзровень вышэй', 'Poziom wyżej', 'Subir um nível', 'Subir un nivel', 'Eine Ebene höher'],
  ['Add the current folder to the favorites', 'Добавить текущую папку в избранное', 'Додати поточну теку в обране', 'Дадаць бягучую папку ў абранае', 'Dodaj bieżący folder do ulubionych', 'Adicionar a pasta atual aos favoritos', 'Añadir la carpeta actual a favoritos', 'Aktuellen Ordner zu den Favoriten hinzufügen'],
  // ---- top menu
  ['Files', 'Файлы', 'Файли', 'Файлы', 'Pliki', 'Arquivos', 'Archivos', 'Dateien'],
  ['Mark', 'Выделение', 'Виділення', 'Вылучэнне', 'Zaznacz', 'Marcar', 'Marcar', 'Markieren'],
  ['Commands', 'Команды', 'Команди', 'Каманды', 'Polecenia', 'Comandos', 'Comandos', 'Befehle'],
  ['Net', 'Сеть', 'Мережа', 'Сетка', 'Sieć', 'Rede', 'Red', 'Netz'],
  ['Show', 'Вид', 'Вигляд', 'Выгляд', 'Widok', 'Exibir', 'Ver', 'Ansicht'],
  ['Configuration', 'Настройки', 'Налаштування', 'Налады', 'Konfiguracja', 'Configuração', 'Configuración', 'Konfiguration'],
  ['Start', 'Старт', 'Старт', 'Старт', 'Start', 'Iniciar', 'Inicio', 'Start'],
  // ---- Files menu
  ['View', 'Просмотр', 'Перегляд', 'Прагляд', 'Podgląd', 'Visualizar', 'Ver', 'Anzeigen'],
  ['Edit', 'Правка', 'Редагування', 'Праўка', 'Edytuj', 'Editar', 'Editar', 'Bearbeiten'],
  ['Edit New File...', 'Создать и править файл...', 'Створити і редагувати файл...', 'Стварыць і правіць файл...', 'Edytuj nowy plik...', 'Editar novo arquivo...', 'Editar archivo nuevo...', 'Neue Datei bearbeiten...'],
  ['Open With Default Application', 'Открыть программой по умолчанию', 'Відкрити програмою за замовчуванням', 'Адкрыць праграмай па змаўчанні', 'Otwórz w domyślnej aplikacji', 'Abrir com o aplicativo padrão', 'Abrir con la aplicación predeterminada', 'Mit Standardanwendung öffnen'],
  ['Run in ZX Spectrum Emulator', 'Запустить в эмуляторе ZX Spectrum', 'Запустити в емуляторі ZX Spectrum', 'Запусціць у эмулятары ZX Spectrum', 'Uruchom w emulatorze ZX Spectrum', 'Executar no emulador ZX Spectrum', 'Ejecutar en el emulador ZX Spectrum', 'Im ZX-Spectrum-Emulator starten'],
  ['Change Attributes...', 'Изменить атрибуты...', 'Змінити атрибути...', 'Змяніць атрыбуты...', 'Zmień atrybuty...', 'Alterar atributos...', 'Cambiar atributos...', 'Attribute ändern...'],
  ['Pack...', 'Упаковать...', 'Запакувати...', 'Запакаваць...', 'Pakuj...', 'Compactar...', 'Comprimir...', 'Packen...'],
  ['Unpack Specific Files...', 'Распаковать файлы...', 'Розпакувати файли...', 'Распакаваць файлы...', 'Rozpakuj pliki...', 'Descompactar arquivos...', 'Descomprimir archivos...', 'Dateien entpacken...'],
  ['Test Archive(s)', 'Проверить архив(ы)', 'Перевірити архів(и)', 'Праверыць архіў(ы)', 'Testuj archiwa', 'Testar arquivo(s)', 'Probar archivo(s)', 'Archiv(e) prüfen'],
  ['Compare By Content...', 'Сравнить по содержимому...', 'Порівняти за вмістом...', 'Параўнаць па змесціве...', 'Porównaj zawartość...', 'Comparar por conteúdo...', 'Comparar por contenido...', 'Nach Inhalt vergleichen...'],
  ['Properties...', 'Свойства...', 'Властивості...', 'Уласцівасці...', 'Właściwości...', 'Propriedades...', 'Propiedades...', 'Eigenschaften...'],
  ['Calculate Occupied Space...', 'Подсчитать занятое место...', 'Підрахувати зайняте місце...', 'Падлічыць занятае месца...', 'Oblicz zajęte miejsce...', 'Calcular espaço ocupado...', 'Calcular espacio ocupado...', 'Belegten Platz berechnen...'],
  ['Multi-Rename Tool...', 'Групповое переименование...', 'Групове перейменування...', 'Групавое перайменаванне...', 'Zmiana nazw wielu plików...', 'Renomear em massa...', 'Renombrar varios...', 'Mehrfach umbenennen...'],
  ['Rename (Shift+F6)', 'Переименовать (Shift+F6)', 'Перейменувати (Shift+F6)', 'Перайменаваць (Shift+F6)', 'Zmień nazwę (Shift+F6)', 'Renomear (Shift+F6)', 'Renombrar (Shift+F6)', 'Umbenennen (Shift+F6)'],
  ['Edit Comment...', 'Правка комментария...', 'Редагувати коментар...', 'Правіць каментарый...', 'Edytuj komentarz...', 'Editar comentário...', 'Editar comentario...', 'Kommentar bearbeiten...'],
  ['Split File...', 'Разбить файл...', 'Розбити файл...', 'Разбіць файл...', 'Podziel plik...', 'Dividir arquivo...', 'Dividir archivo...', 'Datei teilen...'],
  ['Combine Files...', 'Склеить файлы...', 'Склеїти файли...', 'Склеіць файлы...', 'Połącz pliki...', 'Combinar arquivos...', 'Combinar archivos...', 'Dateien zusammenfügen...'],
  ['Encode File (MIME, UUE)...', 'Кодировать файл (MIME, UUE)...', 'Кодувати файл (MIME, UUE)...', 'Кадзіраваць файл (MIME, UUE)...', 'Koduj plik (MIME, UUE)...', 'Codificar arquivo (MIME, UUE)...', 'Codificar archivo (MIME, UUE)...', 'Datei kodieren (MIME, UUE)...'],
  ['Decode File (MIME, UUE)...', 'Декодировать файл (MIME, UUE)...', 'Декодувати файл (MIME, UUE)...', 'Дэкадзіраваць файл (MIME, UUE)...', 'Dekoduj plik (MIME, UUE)...', 'Decodificar arquivo (MIME, UUE)...', 'Decodificar archivo (MIME, UUE)...', 'Datei dekodieren (MIME, UUE)...'],
  ['Create Checksum File(s)...', 'Создать файлы контрольных сумм...', 'Створити файли контрольних сум...', 'Стварыць файлы кантрольных сум...', 'Utwórz pliki sum kontrolnych...', 'Criar arquivos de checksum...', 'Crear archivos de suma de verificación...', 'Prüfsummendateien erstellen...'],
  ['Verify Checksums...', 'Проверить контрольные суммы...', 'Перевірити контрольні суми...', 'Праверыць кантрольныя сумы...', 'Sprawdź sumy kontrolne...', 'Verificar checksums...', 'Verificar sumas de verificación...', 'Prüfsummen überprüfen...'],
  ['Quit', 'Выход', 'Вихід', 'Выхад', 'Zakończ', 'Sair', 'Salir', 'Beenden'],
  // ---- Mark menu
  ['Select Group...', 'Выделить группу...', 'Виділити групу...', 'Вылучыць групу...', 'Zaznacz grupę...', 'Selecionar grupo...', 'Seleccionar grupo...', 'Gruppe auswählen...'],
  ['Unselect Group...', 'Снять выделение с группы...', 'Зняти виділення з групи...', 'Зняць вылучэнне з групы...', 'Odznacz grupę...', 'Desmarcar grupo...', 'Deseleccionar grupo...', 'Gruppe abwählen...'],
  ['Select All', 'Выделить все', 'Виділити все', 'Вылучыць усё', 'Zaznacz wszystko', 'Selecionar tudo', 'Seleccionar todo', 'Alles auswählen'],
  ['Unselect All', 'Снять все выделение', 'Зняти все виділення', 'Зняць усё вылучэнне', 'Odznacz wszystko', 'Desmarcar tudo', 'Deseleccionar todo', 'Alles abwählen'],
  ['Invert Selection', 'Инвертировать выделение', 'Інвертувати виділення', 'Інвертаваць вылучэнне', 'Odwróć zaznaczenie', 'Inverter seleção', 'Invertir selección', 'Auswahl umkehren'],
  ['Select All With Same Extension', 'Выделить все с тем же расширением', 'Виділити всі з тим самим розширенням', 'Вылучыць усе з тым жа пашырэннем', 'Zaznacz wszystkie z tym samym rozszerzeniem', 'Selecionar todos com a mesma extensão', 'Seleccionar todos con la misma extensión', 'Alle mit gleicher Endung auswählen'],
  ['Compare Directories', 'Сравнить каталоги', 'Порівняти каталоги', 'Параўнаць каталогі', 'Porównaj katalogi', 'Comparar diretórios', 'Comparar directorios', 'Verzeichnisse vergleichen'],
  ['Copy Selected Names To Clipboard', 'Копировать имена выделенных в буфер', 'Копіювати імена виділених у буфер', 'Капіраваць імёны вылучаных у буфер', 'Kopiuj zaznaczone nazwy do schowka', 'Copiar nomes selecionados', 'Copiar nombres seleccionados', 'Gewählte Namen kopieren'],
  ['Copy Names With Path To Clipboard', 'Копировать имена с путями в буфер', 'Копіювати імена з шляхами в буфер', 'Капіраваць імёны з шляхамі ў буфер', 'Kopiuj nazwy ze ścieżkami do schowka', 'Copiar nomes com caminho', 'Copiar nombres con ruta', 'Namen mit Pfad kopieren'],
  // ---- Commands / Net / Show / Config
  ['Synchronize Dirs...', 'Синхронизировать каталоги...', 'Синхронізувати каталоги...', 'Сінхранізаваць каталогі...', 'Synchronizuj katalogi...', 'Sincronizar diretórios...', 'Sincronizar directorios...', 'Verzeichnisse synchronisieren...'],
  ['Directory Hotlist', 'Избранные папки', 'Обрані теки', 'Абраныя папкі', 'Ulubione katalogi', 'Diretórios favoritos', 'Directorios favoritos', 'Verzeichnis-Favoriten'],
  ['Music Player: Play / Pause', 'Плеер: воспроизведение / пауза', 'Плеєр: відтворення / пауза', 'Плэер: прайграванне / паўза', 'Odtwarzacz: odtwarzaj / pauza', 'Player: reproduzir / pausar', 'Reproductor: reproducir / pausa', 'Player: Wiedergabe / Pause'],
  ['Music Player: Next Track', 'Плеер: следующий трек', 'Плеєр: наступний трек', 'Плэер: наступны трэк', 'Odtwarzacz: następny utwór', 'Player: próxima faixa', 'Reproductor: pista siguiente', 'Player: nächster Titel'],
  ['Music Player: Previous Track', 'Плеер: предыдущий трек', 'Плеєр: попередній трек', 'Плэер: папярэдні трэк', 'Odtwarzacz: poprzedni utwór', 'Player: faixa anterior', 'Reproductor: pista anterior', 'Player: vorheriger Titel'],
  ['Music Player: Stop', 'Плеер: стоп', 'Плеєр: стоп', 'Плэер: стоп', 'Odtwarzacz: stop', 'Player: parar', 'Reproductor: detener', 'Player: Stopp'],
  ['Go Back', 'Назад', 'Назад', 'Назад', 'Wstecz', 'Voltar', 'Atrás', 'Zurück'],
  ['Go Forward', 'Вперёд', 'Вперед', 'Наперад', 'Dalej', 'Avançar', 'Adelante', 'Vorwärts'],
  ['Source<->Target', 'Источник<->Приёмник', 'Джерело<->Приймач', 'Крыніца<->Прыёмнік', 'Źródło<->Cel', 'Origem<->Destino', 'Origen<->Destino', 'Quelle<->Ziel'],
  ['Target=Source', 'Приёмник=Источник', 'Приймач=Джерело', 'Прыёмнік=Крыніца', 'Cel=Źródło', 'Destino=Origem', 'Destino=Origen', 'Ziel=Quelle'],
  ['Synology NAS...', 'Synology NAS...', 'Synology NAS...', 'Synology NAS...', 'Synology NAS...', 'Synology NAS...', 'Synology NAS...', 'Synology NAS...'],
  ['SSH server...', 'SSH-сервер...', 'SSH-сервер...', 'SSH-сервер...', 'Serwer SSH...', 'Servidor SSH...', 'Servidor SSH...', 'SSH-Server...'],
  ['SSH: Console / File List', 'SSH: консоль / список файлов', 'SSH: консоль / список файлів', 'SSH: кансоль / спіс файлаў', 'SSH: konsola / lista plików', 'SSH: console / lista de arquivos', 'SSH: consola / lista de archivos', 'SSH: Konsole / Dateiliste'],
  ['Disconnect (NAS / SSH)', 'Отключиться (NAS / SSH)', 'Від’єднатися (NAS / SSH)', 'Адключыцца (NAS / SSH)', 'Rozłącz (NAS / SSH)', 'Desconectar (NAS / SSH)', 'Desconectar (NAS / SSH)', 'Trennen (NAS / SSH)'],
  ['Left drive list', 'Список дисков слева', 'Список дисків ліворуч', 'Спіс дыскаў злева', 'Lista dysków po lewej', 'Lista de unidades à esquerda', 'Lista de unidades izquierda', 'Laufwerksliste links'],
  ['Right drive list', 'Список дисков справа', 'Список дисків праворуч', 'Спіс дыскаў справа', 'Lista dysków po prawej', 'Lista de unidades à direita', 'Lista de unidades derecha', 'Laufwerksliste rechts'],
  ['FTP Connect...', 'FTP-соединение...', 'FTP-з’єднання...', 'FTP-злучэнне...', 'Połączenie FTP...', 'Conexão FTP...', 'Conexión FTP...', 'FTP-Verbindung...'],
  ['Quick View Panel', 'Панель быстрого просмотра', 'Панель швидкого перегляду', 'Панэль хуткага прагляду', 'Panel szybkiego podglądu', 'Painel de visualização rápida', 'Panel de vista rápida', 'Schnellansicht-Panel'],
  ['Thumbnails', 'Миниатюры', 'Мініатюри', 'Мініяцюры', 'Miniatury', 'Miniaturas', 'Miniaturas', 'Vorschaubilder'],
  ['New Folder Tab', 'Новая вкладка', 'Нова вкладка', 'Новая ўкладка', 'Nowa karta', 'Nova aba', 'Nueva pestaña', 'Neuer Tab'],
  ['Close Tab', 'Закрыть вкладку', 'Закрити вкладку', 'Закрыць укладку', 'Zamknij kartę', 'Fechar aba', 'Cerrar pestaña', 'Tab schließen'],
  ['Next Tab', 'Следующая вкладка', 'Наступна вкладка', 'Наступная ўкладка', 'Następna karta', 'Próxima aba', 'Pestaña siguiente', 'Nächster Tab'],
  ['Previous Tab', 'Предыдущая вкладка', 'Попередня вкладка', 'Папярэдняя ўкладка', 'Poprzednia karta', 'Aba anterior', 'Pestaña anterior', 'Vorheriger Tab'],
  ['Name', 'Имя', 'Ім’я', 'Імя', 'Nazwa', 'Nome', 'Nombre', 'Name'],
  ['Extension', 'Расширение', 'Розширення', 'Пашырэнне', 'Rozszerzenie', 'Extensão', 'Extensión', 'Erweiterung'],
  ['Time', 'Время', 'Час', 'Час', 'Czas', 'Hora', 'Hora', 'Zeit'],
  ['Size', 'Размер', 'Розмір', 'Памер', 'Rozmiar', 'Tamanho', 'Tamaño', 'Größe'],
  ['Reread Source', 'Обновить', 'Оновити', 'Абнавіць', 'Odśwież', 'Atualizar', 'Actualizar', 'Aktualisieren'],
  ['Check for Updates...', 'Проверить обновления...', 'Перевірити оновлення...', 'Праверыць абнаўленні...', 'Sprawdź aktualizacje...', 'Verificar atualizações...', 'Buscar actualizaciones...', 'Nach Updates suchen...'],
  ['Show toolbar', 'Показать панель инструментов', 'Показати панель інструментів', 'Паказаць панэль інструментаў', 'Pokaż pasek narzędzi', 'Mostrar barra de ferramentas', 'Mostrar barra de herramientas', 'Symbolleiste anzeigen'],
  ['Options...', 'Параметры...', 'Параметри...', 'Параметры...', 'Opcje...', 'Opções...', 'Opciones...', 'Optionen...'],
  ['Language...', 'Язык...', 'Мова...', 'Мова...', 'Język...', 'Idioma...', 'Idioma...', 'Sprache...'],
  ['Open Home Folder', 'Открыть домашнюю папку', 'Відкрити домашню теку', 'Адкрыць хатнюю папку', 'Otwórz folder domowy', 'Abrir pasta pessoal', 'Abrir carpeta personal', 'Home-Ordner öffnen'],
  // ---- panel header / F keys / status
  ['Ext', 'Расш', 'Розш', 'Пашыр', 'Rozsz', 'Ext', 'Ext', 'Erw'],
  ['Date', 'Дата', 'Дата', 'Дата', 'Data', 'Data', 'Fecha', 'Datum'],
  ['Attr', 'Атр', 'Атр', 'Атр', 'Atr', 'Attr', 'Atrib', 'Attr'],
  ['F3 View', 'F3 Просмотр', 'F3 Перегляд', 'F3 Прагляд', 'F3 Podgląd', 'F3 Ver', 'F3 Ver', 'F3 Ansicht'],
  ['F4 Edit', 'F4 Правка', 'F4 Редагув.', 'F4 Праўка', 'F4 Edycja', 'F4 Editar', 'F4 Editar', 'F4 Bearb.'],
  ['F5 Copy', 'F5 Копия', 'F5 Копія', 'F5 Копія', 'F5 Kopiuj', 'F5 Copiar', 'F5 Copiar', 'F5 Kopieren'],
  ['F6 Move', 'F6 Перенос', 'F6 Перенос', 'F6 Перанос', 'F6 Przenieś', 'F6 Mover', 'F6 Mover', 'F6 Versch.'],
  ['F7 NewFolder', 'F7 Папка', 'F7 Тека', 'F7 Папка', 'F7 Katalog', 'F7 Pasta', 'F7 Carpeta', 'F7 Ordner'],
  ['F8 Delete', 'F8 Удалить', 'F8 Видалити', 'F8 Выдаліць', 'F8 Usuń', 'F8 Excluir', 'F8 Borrar', 'F8 Löschen'],
  ['Alt+F4 Exit', 'Alt+F4 Выход', 'Alt+F4 Вихід', 'Alt+F4 Выхад', 'Alt+F4 Wyjście', 'Alt+F4 Sair', 'Alt+F4 Salir', 'Alt+F4 Beenden'],
  // ---- common dialogs
  ['OK', 'ОК', 'ОК', 'ОК', 'OK', 'OK', 'Aceptar', 'OK'],
  ['Cancel', 'Отмена', 'Скасувати', 'Адмена', 'Anuluj', 'Cancelar', 'Cancelar', 'Abbrechen'],
  ['Yes', 'Да', 'Так', 'Так', 'Tak', 'Sim', 'Sí', 'Ja'],
  ['No', 'Нет', 'Ні', 'Не', 'Nie', 'Não', 'No', 'Nein'],
  ['Close', 'Закрыть', 'Закрити', 'Закрыць', 'Zamknij', 'Fechar', 'Cerrar', 'Schließen'],
  ['Save', 'Сохранить', 'Зберегти', 'Захаваць', 'Zapisz', 'Salvar', 'Guardar', 'Speichern'],
  ['Delete', 'Удалить', 'Видалити', 'Выдаліць', 'Usuń', 'Excluir', 'Eliminar', 'Löschen'],
  ['Rename', 'Переименовать', 'Перейменувати', 'Перайменаваць', 'Zmień nazwę', 'Renomear', 'Renombrar', 'Umbenennen'],
  ['Overwrite', 'Заменить', 'Замінити', 'Замяніць', 'Zastąp', 'Substituir', 'Sobrescribir', 'Überschreiben'],
  ['Skip existing', 'Пропустить существующие', 'Пропустити наявні', 'Прапусціць існуючыя', 'Pomiń istniejące', 'Ignorar existentes', 'Omitir existentes', 'Vorhandene überspringen'],
  ['Confirm overwrite', 'Подтверждение замены', 'Підтвердження заміни', 'Пацвярджэнне замены', 'Potwierdź zastąpienie', 'Confirmar substituição', 'Confirmar sobrescritura', 'Überschreiben bestätigen'],
  ['Error', 'Ошибка', 'Помилка', 'Памылка', 'Błąd', 'Erro', 'Error', 'Fehler'],
  ['New folder', 'Новая папка', 'Нова тека', 'Новая папка', 'Nowy folder', 'Nova pasta', 'Nueva carpeta', 'Neuer Ordner'],
  ['Enter new directory name:', 'Введите имя нового каталога:', 'Введіть ім’я нового каталогу:', 'Увядзіце імя новага каталога:', 'Podaj nazwę nowego katalogu:', 'Digite o nome do novo diretório:', 'Introduzca el nombre del nuevo directorio:', 'Name des neuen Verzeichnisses:'],
  ['Rename/Move', 'Переименовать / Переместить', 'Перейменувати / Перемістити', 'Перайменаваць / Перамясціць', 'Zmień nazwę / Przenieś', 'Renomear / Mover', 'Renombrar / Mover', 'Umbenennen / Verschieben'],
  ['Pack files', 'Упаковка файлов', 'Пакування файлів', 'Пакаванне файлаў', 'Pakowanie plików', 'Compactar arquivos', 'Comprimir archivos', 'Dateien packen'],
  ['Unpack files', 'Распаковка файлов', 'Розпакування файлів', 'Распакаванне файлаў', 'Rozpakowanie plików', 'Descompactar arquivos', 'Descomprimir archivos', 'Dateien entpacken'],
  ['Upload', 'Отправка', 'Відправлення', 'Адпраўка', 'Wysyłanie', 'Enviando', 'Subiendo', 'Hochladen'],
  ['Pack', 'Упаковка', 'Пакування', 'Пакаванне', 'Pakowanie', 'Compactar', 'Comprimir', 'Packen'],
  ['Unpack', 'Распаковка', 'Розпакування', 'Распакаванне', 'Rozpakowanie', 'Descompactar', 'Descomprimir', 'Entpacken'],
  ['Archive', 'Архив', 'Архів', 'Архіў', 'Archiwum', 'Arquivo', 'Archivo', 'Archiv'],
  ['Properties', 'Свойства', 'Властивості', 'Уласцівасці', 'Właściwości', 'Propriedades', 'Propiedades', 'Eigenschaften'],
  ['Mask (e.g. *.jpg;*.png):', 'Маска (напр. *.jpg;*.png):', 'Маска (напр. *.jpg;*.png):', 'Маска (напр. *.jpg;*.png):', 'Maska (np. *.jpg;*.png):', 'Máscara (ex.: *.jpg;*.png):', 'Máscara (p. ej. *.jpg;*.png):', 'Maske (z. B. *.jpg;*.png):'],
  // ---- editor / viewer
  ['Edit new file', 'Новый файл', 'Новий файл', 'Новы файл', 'Nowy plik', 'Novo arquivo', 'Archivo nuevo', 'Neue Datei'],
  ['File name:', 'Имя файла:', 'Ім’я файлу:', 'Імя файла:', 'Nazwa pliku:', 'Nome do arquivo:', 'Nombre de archivo:', 'Dateiname:'],
  ['Open externally', 'Открыть во внешней программе', 'Відкрити у зовнішній програмі', 'Адкрыць у знешняй праграме', 'Otwórz zewnętrznie', 'Abrir externamente', 'Abrir externamente', 'Extern öffnen'],
  ['Save as UTF-8', 'Сохранить как UTF-8', 'Зберегти як UTF-8', 'Захаваць як UTF-8', 'Zapisz jako UTF-8', 'Salvar como UTF-8', 'Guardar como UTF-8', 'Als UTF-8 speichern'],
  ['Save with "?"', 'Сохранить с «?»', 'Зберегти з «?»', 'Захаваць з «?»', 'Zapisz z „?”', 'Salvar com "?"', 'Guardar con "?"', 'Mit „?“ speichern'],
  ['Save anyway', 'Всё равно сохранить', 'Все одно зберегти', 'Усё роўна захаваць', 'Zapisz mimo to', 'Salvar mesmo assim', 'Guardar de todos modos', 'Trotzdem speichern'],
  ['Go to line', 'Перейти к строке', 'Перейти до рядка', 'Перайсці да radka', 'Idź do wiersza', 'Ir para a linha', 'Ir a la línea', 'Gehe zu Zeile'],
  ['Line number:', 'Номер строки:', 'Номер рядка:', 'Нумар радка:', 'Numer wiersza:', 'Número da linha:', 'Número de línea:', 'Zeilennummer:'],
  ['Encoding', 'Кодировка', 'Кодування', 'Кадыроўка', 'Kodowanie', 'Codificação', 'Codificación', 'Kodierung'],
  ['Find next', 'Найти далее', 'Знайти далі', 'Знайсці далей', 'Znajdź następny', 'Localizar próximo', 'Buscar siguiente', 'Weitersuchen'],
  ['Replace', 'Заменить', 'Замінити', 'Замяніць', 'Zamień', 'Substituir', 'Reemplazar', 'Ersetzen'],
  ['Replace all', 'Заменить все', 'Замінити все', 'Замяніць усё', 'Zamień wszystko', 'Substituir tudo', 'Reemplazar todo', 'Alle ersetzen'],
  ['Mode', 'Режим', 'Режим', 'Рэжым', 'Tryb', 'Modo', 'Modo', 'Modus'],
  ['Auto', 'Авто', 'Авто', 'Аўта', 'Auto', 'Auto', 'Auto', 'Auto'],
  ['Image', 'Изображение', 'Зображення', 'Выява', 'Obraz', 'Imagem', 'Imagen', 'Bild'],
  ['Text', 'Текст', 'Текст', 'Тэкст', 'Tekst', 'Texto', 'Texto', 'Text'],
  ['Document', 'Документ', 'Документ', 'Дакумент', 'Dokument', 'Documento', 'Documento', 'Dokument'],
  // ---- file tools
  ['Calculate Occupied Space', 'Подсчёт занятого места', 'Підрахунок зайнятого місця', 'Падлік занятага месца', 'Obliczanie zajętego miejsca', 'Espaço ocupado', 'Espacio ocupado', 'Belegter Platz'],
  ['Edit Comment', 'Комментарий', 'Коментар', 'Каментарый', 'Komentarz', 'Comentário', 'Comentario', 'Kommentar'],
  ['Change Attributes', 'Изменение атрибутов', 'Зміна атрибутів', 'Змяненне атрыбутаў', 'Zmiana atrybutów', 'Alterar atributos', 'Cambiar atributos', 'Attribute ändern'],
  ['Create Checksum File(s)', 'Создание файлов контрольных сумм', 'Створення файлів контрольних сум', 'Стварэнне файлаў кантрольных сум', 'Tworzenie plików sum kontrolnych', 'Criar arquivos de checksum', 'Crear archivos de suma de verificación', 'Prüfsummendateien erstellen'],
  ['Verify Checksums', 'Проверка контрольных сумм', 'Перевірка контрольних сум', 'Праверка кантрольных сум', 'Sprawdzanie sum kontrolnych', 'Verificar checksums', 'Verificar sumas de verificación', 'Prüfsummen prüfen'],
  ['Split File', 'Разбиение файла', 'Розбиття файлу', 'Разбіццё файла', 'Dzielenie pliku', 'Dividir arquivo', 'Dividir archivo', 'Datei teilen'],
  ['Combine Files', 'Склейка файлов', 'Склеювання файлів', 'Склейка файлаў', 'Łączenie plików', 'Combinar arquivos', 'Combinar archivos', 'Dateien zusammenfügen'],
  ['Encode File', 'Кодирование файла', 'Кодування файлу', 'Кадзіраванне файла', 'Kodowanie pliku', 'Codificar arquivo', 'Codificar archivo', 'Datei kodieren'],
  ['Decode File', 'Декодирование файла', 'Декодування файлу', 'Дэкадзіраванне файла', 'Dekodowanie pliku', 'Decodificar arquivo', 'Decodificar archivo', 'Datei dekodieren'],
  ['Compare By Content', 'Сравнение по содержимому', 'Порівняння за вмістом', 'Параўнанне па змесціве', 'Porównanie zawartości', 'Comparar por conteúdo', 'Comparar por contenido', 'Nach Inhalt vergleichen'],
  ['Next difference', 'Следующее отличие', 'Наступна відмінність', 'Наступнае адрозненне', 'Następna różnica', 'Próxima diferença', 'Siguiente diferencia', 'Nächster Unterschied'],
  ['Algorithm:', 'Алгоритм:', 'Алгоритм:', 'Алгарытм:', 'Algorytm:', 'Algoritmo:', 'Algoritmo:', 'Algorithmus:'],
  ['Target folder:', 'Папка назначения:', 'Тека призначення:', 'Папка прызначэння:', 'Folder docelowy:', 'Pasta de destino:', 'Carpeta de destino:', 'Zielordner:'],
  ['Part size:', 'Размер части:', 'Розмір частини:', 'Памер часткі:', 'Rozmiar części:', 'Tamanho da parte:', 'Tamaño de la parte:', 'Teilgröße:'],
  ['presets', 'шаблоны', 'шаблони', 'шаблоны', 'wzorce', 'predefinições', 'preajustes', 'Vorgaben'],
  ['Format:', 'Формат:', 'Формат:', 'Фармат:', 'Format:', 'Formato:', 'Formato:', 'Format:'],
  ['Updating', 'Обновление', 'Оновлення', 'Абнаўленне', 'Aktualizacja', 'Atualizando', 'Actualizando', 'Aktualisierung'],
  ['Update', 'Обновление', 'Оновлення', 'Абнаўленне', 'Aktualizacja', 'Atualização', 'Actualización', 'Update'],
  ['Update available', 'Доступно обновление', 'Доступне оновлення', 'Даступна абнаўленне', 'Dostępna aktualizacja', 'Atualização disponível', 'Actualización disponible', 'Update verfügbar'],
  ['Update now', 'Обновить сейчас', 'Оновити зараз', 'Абнавіць зараз', 'Aktualizuj teraz', 'Atualizar agora', 'Actualizar ahora', 'Jetzt aktualisieren'],
  ['Later', 'Позже', 'Пізніше', 'Пазней', 'Później', 'Mais tarde', 'Más tarde', 'Später'],
  ['Skip this version', 'Пропустить эту версию', 'Пропустити цю версію', 'Прапусціць гэту версію', 'Pomiń tę wersję', 'Ignorar esta versão', 'Omitir esta versión', 'Diese Version überspringen'],
  ['Check for Updates', 'Проверка обновлений', 'Перевірка оновлень', 'Праверка абнаўленняў', 'Sprawdzanie aktualizacji', 'Verificar atualizações', 'Buscar actualizaciones', 'Nach Updates suchen'],
  ['ZX Spectrum emulator', 'Эмулятор ZX Spectrum', 'Емулятор ZX Spectrum', 'Эмулятар ZX Spectrum', 'Emulator ZX Spectrum', 'Emulador ZX Spectrum', 'Emulador ZX Spectrum', 'ZX-Spectrum-Emulator'],
  ['bytes', 'байт', 'байт', 'байт', 'bajtów', 'bytes', 'bytes', 'Bytes'],
  ['kbytes', 'Кбайт', 'Кбайт', 'Кбайт', 'KB', 'KB', 'KB', 'KB'],
  ['Mbytes', 'Мбайт', 'Мбайт', 'Мбайт', 'MB', 'MB', 'MB', 'MB'],
  ['Gbytes', 'Гбайт', 'Гбайт', 'Гбайт', 'GB', 'GB', 'GB', 'GB'],
  // ---- hotlist / multi-rename
  ['Rename entry', 'Переименование записи', 'Перейменування запису', 'Перайменаванне запісу', 'Zmiana nazwy wpisu', 'Renomear entrada', 'Renombrar entrada', 'Eintrag umbenennen'],
  ['No favourite folders yet.', 'Избранных папок пока нет.', 'Обраних тек поки немає.', 'Абраных папак пакуль няма.', 'Brak ulubionych folderów.', 'Ainda não há pastas favoritas.', 'Aún no hay carpetas favoritas.', 'Noch keine Favoriten.'],
  ['Add current dir', 'Добавить текущий каталог', 'Додати поточний каталог', 'Дадаць бягучы каталог', 'Dodaj bieżący katalog', 'Adicionar diretório atual', 'Añadir directorio actual', 'Aktuelles Verzeichnis hinzufügen'],
  ['Configure...', 'Настроить...', 'Налаштувати...', 'Наладзіць...', 'Konfiguruj...', 'Configurar...', 'Configurar...', 'Konfigurieren...'],
  ['Import from Total Commander', 'Импорт из Total Commander', 'Імпорт з Total Commander', 'Імпарт з Total Commander', 'Importuj z Total Commander', 'Importar do Total Commander', 'Importar de Total Commander', 'Aus Total Commander importieren'],
  ['Save settings', 'Сохранение настроек', 'Збереження налаштувань', 'Захаванне налад', 'Zapis ustawień', 'Salvar configurações', 'Guardar ajustes', 'Einstellungen speichern'],
  ['Name of the settings:', 'Имя настроек:', 'Назва налаштувань:', 'Назва налад:', 'Nazwa ustawień:', 'Nome das configurações:', 'Nombre de los ajustes:', 'Name der Einstellungen:'],
  ['Multi-Rename Tool', 'Групповое переименование', 'Групове перейменування', 'Групавое перайменаванне', 'Zmiana nazw wielu plików', 'Renomear em massa', 'Renombrar varios', 'Mehrfach umbenennen'],
  ['Rename mask: file name', 'Маска имени файла', 'Маска імені файлу', 'Маска імя файла', 'Maska nazwy pliku', 'Máscara do nome', 'Máscara del nombre', 'Namensmaske'],
  ['Search & Replace', 'Поиск и замена', 'Пошук і заміна', 'Пошук і замена', 'Znajdź i zamień', 'Localizar e substituir', 'Buscar y reemplazar', 'Suchen & Ersetzen'],
  ['Search for:', 'Искать:', 'Шукати:', 'Шукаць:', 'Szukaj:', 'Procurar:', 'Buscar:', 'Suchen nach:'],
  ['Replace with:', 'Заменить на:', 'Замінити на:', 'Замяніць на:', 'Zamień na:', 'Substituir por:', 'Reemplazar con:', 'Ersetzen durch:'],
  ['Define counter [C]', 'Счётчик [C]', 'Лічильник [C]', 'Лічыльнік [C]', 'Licznik [C]', 'Contador [C]', 'Contador [C]', 'Zähler [C]'],
  ['Start at:', 'Начать с:', 'Почати з:', 'Пачаць з:', 'Zacznij od:', 'Começar em:', 'Empezar en:', 'Beginnen bei:'],
  ['Step by:', 'Шаг:', 'Крок:', 'Крок:', 'Krok:', 'Passo:', 'Paso:', 'Schritt:'],
  ['Digits:', 'Цифр:', 'Цифр:', 'Лічбаў:', 'Cyfr:', 'Dígitos:', 'Dígitos:', 'Stellen:'],
  ['Upper/lowercase:', 'Регистр:', 'Регістр:', 'Рэгістр:', 'Wielkość liter:', 'Maiúsculas/minúsculas:', 'Mayúsculas/minúsculas:', 'Groß-/Kleinschreibung:'],
  ['Unchanged', 'Без изменений', 'Без змін', 'Без змен', 'Bez zmian', 'Inalterado', 'Sin cambios', 'Unverändert'],
  ['UPPERCASE', 'ЗАГЛАВНЫЕ', 'ВЕЛИКІ', 'ВЯЛІКІЯ', 'WIELKIE', 'MAIÚSCULAS', 'MAYÚSCULAS', 'GROSSBUCHSTABEN'],
  ['lowercase', 'строчные', 'малі', 'малыя', 'małe', 'minúsculas', 'minúsculas', 'Kleinbuchstaben'],
  ['First letter upper', 'Первая буква заглавная', 'Перша літера велика', 'Першая літара вялікая', 'Pierwsza litera wielka', 'Primeira letra maiúscula', 'Primera letra mayúscula', 'Erster Buchstabe groß'],
  ['Each Word Upper', 'Каждое Слово С Заглавной', 'Кожне Слово З Великої', 'Кожнае Слова З Вялікай', 'Każde Słowo Wielką', 'Cada Palavra Maiúscula', 'Cada Palabra En Mayúscula', 'Jedes Wort Groß'],
  ['Save settings...', 'Сохранить настройки...', 'Зберегти налаштування...', 'Захаваць налады...', 'Zapisz ustawienia...', 'Salvar configurações...', 'Guardar ajustes...', 'Einstellungen speichern...'],
  ['Load settings...', 'Загрузить настройки...', 'Завантажити налаштування...', 'Загрузіць налады...', 'Wczytaj ustawienia...', 'Carregar configurações...', 'Cargar ajustes...', 'Einstellungen laden...'],
  ['Old name', 'Старое имя', 'Старе ім’я', 'Старое імя', 'Stara nazwa', 'Nome antigo', 'Nombre anterior', 'Alter Name'],
  ['New name', 'Новое имя', 'Нове ім’я', 'Новае імя', 'Nowa nazwa', 'Novo nome', 'Nombre nuevo', 'Neuer Name'],
  ['Location', 'Расположение', 'Розташування', 'Размяшчэнне', 'Lokalizacja', 'Local', 'Ubicación', 'Ort'],
  ['Start!', 'Старт!', 'Старт!', 'Старт!', 'Start!', 'Iniciar!', '¡Iniciar!', 'Start!'],
  ['Undo', 'Отменить', 'Скасувати дію', 'Адрабіць', 'Cofnij', 'Desfazer', 'Deshacer', 'Rückgängig'],
  ['Result list', 'Список результата', 'Список результату', 'Спіс выніку', 'Lista wyników', 'Lista de resultados', 'Lista de resultados', 'Ergebnisliste'],
  ['Reset', 'Сброс', 'Скинути', 'Скід', 'Resetuj', 'Redefinir', 'Restablecer', 'Zurücksetzen'],
  ['Match case', 'С учётом регистра', 'З урахуванням регістру', 'З улікам рэгістру', 'Uwzględnij wielkość liter', 'Diferenciar maiúsculas', 'Coincidir mayúsculas', 'Groß-/Kleinschreibung'],
  // ---- connections
  ['Select the private key file', 'Выберите файл закрытого ключа', 'Виберіть файл закритого ключа', 'Абярыце файл закрытага ключа', 'Wybierz plik klucza prywatnego', 'Selecione o arquivo da chave privada', 'Seleccione el archivo de clave privada', 'Datei mit dem privaten Schlüssel wählen'],
  ['Delete connection', 'Удалить подключение', 'Видалити підключення', 'Выдаліць падключэнне', 'Usuń połączenie', 'Excluir conexão', 'Eliminar conexión', 'Verbindung löschen'],
  ['Name:', 'Имя:', 'Ім’я:', 'Імя:', 'Nazwa:', 'Nome:', 'Nombre:', 'Name:'],
  ['Address:', 'Адрес:', 'Адреса:', 'Адрас:', 'Adres:', 'Endereço:', 'Dirección:', 'Adresse:'],
  ['Host:', 'Хост:', 'Хост:', 'Хост:', 'Host:', 'Host:', 'Host:', 'Host:'],
  ['Port:', 'Порт:', 'Порт:', 'Порт:', 'Port:', 'Porta:', 'Puerto:', 'Port:'],
  ['Open as:', 'Открывать как:', 'Відкривати як:', 'Адкрываць як:', 'Otwórz jako:', 'Abrir como:', 'Abrir como:', 'Öffnen als:'],
  ['Disk (file list) - Ctrl+O shows the console', 'Диск (список файлов) - Ctrl+O показывает консоль', 'Диск (список файлів) - Ctrl+O показує консоль', 'Дыск (спіс файлаў) - Ctrl+O паказвае кансоль', 'Dysk (lista plików) - Ctrl+O pokazuje konsolę', 'Disco (lista de arquivos) - Ctrl+O mostra o console', 'Disco (lista de archivos) - Ctrl+O muestra la consola', 'Laufwerk (Dateiliste) - Strg+O zeigt die Konsole'],
  ['Console - Ctrl+O shows the file list', 'Консоль - Ctrl+O показывает список файлов', 'Консоль - Ctrl+O показує список файлів', 'Кансоль - Ctrl+O паказвае спіс файлаў', 'Konsola - Ctrl+O pokazuje listę plików', 'Console - Ctrl+O mostra a lista de arquivos', 'Consola - Ctrl+O muestra la lista de archivos', 'Konsole - Strg+O zeigt die Dateiliste'],
  ['User:', 'Пользователь:', 'Користувач:', 'Карыстальнік:', 'Użytkownik:', 'Usuário:', 'Usuario:', 'Benutzer:'],
  ['Key file:', 'Файл ключа:', 'Файл ключа:', 'Файл ключа:', 'Plik klucza:', 'Arquivo de chave:', 'Archivo de clave:', 'Schlüsseldatei:'],
  ['Password:', 'Пароль:', 'Пароль:', 'Пароль:', 'Hasło:', 'Senha:', 'Contraseña:', 'Passwort:'],
  ['App key:', 'Ключ приложения:', 'Ключ застосунку:', 'Ключ праграмы:', 'Klucz aplikacji:', 'Chave do aplicativo:', 'Clave de la aplicación:', 'App-Schlüssel:'],
  ['Client ID:', 'ID клиента:', 'ID клієнта:', 'ID кліента:', 'ID klienta:', 'ID do cliente:', 'ID de cliente:', 'Client-ID:'],
  ['Client secret:', 'Секрет клиента:', 'Секрет клієнта:', 'Сакрэт кліента:', 'Sekret klienta:', 'Segredo do cliente:', 'Secreto del cliente:', 'Client-Secret:'],
  ['Use a different account', 'Другой аккаунт', 'Інший акаунт', 'Іншы акаўнт', 'Użyj innego konta', 'Usar outra conta', 'Usar otra cuenta', 'Anderes Konto verwenden'],
  ['Settings and setup help...', 'Настройки и справка...', 'Налаштування і довідка...', 'Налады і даведка...', 'Ustawienia i pomoc...', 'Configurações e ajuda...', 'Ajustes y ayuda...', 'Einstellungen und Hilfe...'],
  ['Connect', 'Подключиться', 'Підключитися', 'Падключыцца', 'Połącz', 'Conectar', 'Conectar', 'Verbinden'],
  ['New', 'Новое', 'Нове', 'Новае', 'Nowe', 'Novo', 'Nuevo', 'Neu'],
  ['Sign in with Google', 'Войти через Google', 'Увійти через Google', 'Увайсці праз Google', 'Zaloguj przez Google', 'Entrar com o Google', 'Iniciar sesión con Google', 'Mit Google anmelden'],
  ['Your files open in a panel like an ordinary disk: copy, view, rename and delete.', 'Ваши файлы открываются в панели как обычный диск: копирование, просмотр, переименование и удаление.', 'Ваші файли відкриваються в панелі як звичайний диск: копіювання, перегляд, перейменування і видалення.', 'Вашы файлы адкрываюцца ў панэлі як звычайны дыск: капіяванне, прагляд, перайменаванне і выдаленне.', 'Twoje pliki otwierają się w panelu jak zwykły dysk: kopiowanie, podgląd, zmiana nazw i usuwanie.', 'Seus arquivos abrem em um painel como um disco comum: copiar, visualizar, renomear e excluir.', 'Tus archivos se abren en un panel como un disco normal: copiar, ver, renombrar y eliminar.', 'Ihre Dateien öffnen sich im Panel wie ein normales Laufwerk: kopieren, ansehen, umbenennen und löschen.'],
  ['You are signed in. Press Connect to open your files.', 'Вход выполнен. Нажмите «Подключиться», чтобы открыть файлы.', 'Вхід виконано. Натисніть «Підключитися», щоб відкрити файли.', 'Уваход выкананы. Націсніце «Падключыцца», каб адкрыць файлы.', 'Zalogowano. Naciśnij „Połącz”, aby otworzyć pliki.', 'Você está conectado. Clique em Conectar para abrir seus arquivos.', 'Has iniciado sesión. Pulsa Conectar para abrir tus archivos.', 'Sie sind angemeldet. Drücken Sie „Verbinden“, um Ihre Dateien zu öffnen.'],
  ['Sign-in happens in your browser; your password stays with Google.', 'Вход выполняется в браузере, пароль остаётся у Google.', 'Вхід виконується в браузері, пароль залишається в Google.', 'Уваход выконваецца ў браўзеры, пароль застаецца ў Google.', 'Logujesz się w przeglądarce; hasło zostaje u Google.', 'O login é feito no navegador; sua senha fica com o Google.', 'Inicias sesión en el navegador; tu contraseña se queda en Google.', 'Die Anmeldung erfolgt im Browser; Ihr Passwort bleibt bei Google.'],
  ['Sign-in happens in your browser; your password stays with Dropbox.', 'Вход выполняется в браузере, пароль остаётся у Dropbox.', 'Вхід виконується в браузері, пароль залишається в Dropbox.', 'Уваход выконваецца ў браўзеры, пароль застаецца ў Dropbox.', 'Logujesz się w przeglądarce; hasło zostaje u Dropbox.', 'O login é feito no navegador; sua senha fica com o Dropbox.', 'Inicias sesión en el navegador; tu contraseña se queda en Dropbox.', 'Die Anmeldung erfolgt im Browser; Ihr Passwort bleibt bei Dropbox.'],
  ['Sign in with Dropbox', 'Войти через Dropbox', 'Увійти через Dropbox', 'Увайсці праз Dropbox', 'Zaloguj przez Dropbox', 'Entrar com o Dropbox', 'Iniciar sesión con Dropbox', 'Mit Dropbox anmelden'],
  ['Player', 'Плеер', 'Плеєр', 'Плэер', 'Odtwarzacz', 'Player', 'Reproductor', 'Player'],
  // ---- find files
  ['Find Files', 'Поиск файлов', 'Пошук файлів', 'Пошук файлаў', 'Szukaj plików', 'Localizar arquivos', 'Buscar archivos', 'Dateien suchen'],
  ['General', 'Общие', 'Загальні', 'Агульныя', 'Ogólne', 'Geral', 'General', 'Allgemein'],
  ['Advanced', 'Дополнительно', 'Додатково', 'Дадаткова', 'Zaawansowane', 'Avançado', 'Avanzado', 'Erweitert'],
  ['Load/Save', 'Загрузка / сохранение', 'Завантаження / збереження', 'Загрузка / захаванне', 'Wczytaj / zapisz', 'Carregar / salvar', 'Cargar / guardar', 'Laden / Speichern'],
  ['Search in:', 'Искать в:', 'Шукати в:', 'Шукаць у:', 'Szukaj w:', 'Procurar em:', 'Buscar en:', 'Suchen in:'],
  ['Panels', 'Панели', 'Панелі', 'Панэлі', 'Panele', 'Painéis', 'Paneles', 'Panels'],
  ['Depth', 'Глубина', 'Глибина', 'Глыбіня', 'Głębokość', 'Profundidade', 'Profundidad', 'Tiefe'],
  ['Attributes:', 'Атрибуты:', 'Атрибути:', 'Атрыбуты:', 'Atrybuty:', 'Atributos:', 'Atributos:', 'Attribute:'],
  ['click: yes / no / any', 'щелчок: да / нет / любой', 'клік: так / ні / будь-який', 'клік: так / не / любы', 'kliknij: tak / nie / dowolny', 'clique: sim / não / qualquer', 'clic: sí / no / cualquiera', 'Klick: ja / nein / egal'],
  ['Find duplicate files:', 'Искать дубликаты:', 'Шукати дублікати:', 'Шукаць дублікаты:', 'Szukaj duplikatów:', 'Procurar duplicados:', 'Buscar duplicados:', 'Duplikate suchen:'],
  ['Save current', 'Сохранить текущее', 'Зберегти поточне', 'Захаваць бягучае', 'Zapisz bieżące', 'Salvar atual', 'Guardar actual', 'Aktuelle speichern'],
  ['Load', 'Загрузить', 'Завантажити', 'Загрузіць', 'Wczytaj', 'Carregar', 'Cargar', 'Laden'],
  ['Folder', 'Папка', 'Тека', 'Папка', 'Folder', 'Pasta', 'Carpeta', 'Ordner'],
  ['Start search', 'Начать поиск', 'Почати пошук', 'Пачаць пошук', 'Rozpocznij szukanie', 'Iniciar busca', 'Iniciar búsqueda', 'Suche starten'],
  ['Go to file', 'Перейти к файлу', 'Перейти до файлу', 'Перайсці да файла', 'Przejdź do pliku', 'Ir para o arquivo', 'Ir al archivo', 'Zur Datei springen'],
  ['all (unlimited)', 'все (без ограничений)', 'усі (без обмежень)', 'усе (без абмежаванняў)', 'wszystkie (bez limitu)', 'todos (ilimitado)', 'todos (sin límite)', 'alle (unbegrenzt)'],
  ['current dir only', 'только текущая папка', 'лише поточна тека', 'толькі бягучая папка', 'tylko bieżący katalog', 'somente o diretório atual', 'solo el directorio actual', 'nur aktuelles Verzeichnis'],
  ['Find text', 'Искать текст', 'Шукати текст', 'Шукаць тэкст', 'Znajdź tekst', 'Procurar texto', 'Buscar texto', 'Text suchen'],
  ['Whole words only', 'Только слова целиком', 'Лише слова цілком', 'Толькі словы цалкам', 'Tylko całe słowa', 'Somente palavras inteiras', 'Solo palabras completas', 'Nur ganze Wörter'],
  ['Case sensitive', 'С учётом регистра', 'З урахуванням регістру', 'З улікам рэгістру', 'Uwzględnij wielkość liter', 'Diferenciar maiúsculas', 'Distinguir mayúsculas', 'Groß-/Kleinschreibung'],
  ['Find files NOT containing the text', 'Файлы, НЕ содержащие текст', 'Файли, що НЕ містять текст', 'Файлы, якія НЕ ўтрымліваюць тэкст', 'Pliki NIE zawierające tekstu', 'Arquivos que NÃO contêm o texto', 'Archivos que NO contienen el texto', 'Dateien, die den Text NICHT enthalten'],
  ['Only in selected items', 'Только в выделенном', 'Лише у виділеному', 'Толькі ў вылучаным', 'Tylko w zaznaczonych', 'Somente nos itens selecionados', 'Solo en los seleccionados', 'Nur in ausgewählten Elementen'],
  ['Search in zip archives (names and text)', 'Искать в zip-архивах (имена и текст)', 'Шукати в zip-архівах (імена і текст)', 'Шукаць у zip-архівах (імёны і тэкст)', 'Szukaj w archiwach zip (nazwy i tekst)', 'Procurar em arquivos zip (nomes e texto)', 'Buscar en archivos zip (nombres y texto)', 'In ZIP-Archiven suchen (Namen und Text)'],
  ['Skip binary files (video, images, programs)', 'Пропускать бинарные файлы (видео, картинки, программы)', 'Пропускати бінарні файли (відео, картинки, програми)', 'Прапускаць бінарныя файлы (відэа, выявы, праграмы)', 'Pomijaj pliki binarne (wideo, obrazy, programy)', 'Ignorar arquivos binários (vídeo, imagens, programas)', 'Omitir archivos binarios (vídeo, imágenes, programas)', 'Binärdateien überspringen (Video, Bilder, Programme)'],
  ['Read only', 'Только чтение', 'Лише читання', 'Толькі чытанне', 'Tylko do odczytu', 'Somente leitura', 'Solo lectura', 'Schreibgeschützt'],
  ['Hidden', 'Скрытый', 'Прихований', 'Схаваны', 'Ukryty', 'Oculto', 'Oculto', 'Versteckt'],
  ['Directory', 'Каталог', 'Каталог', 'Каталог', 'Katalog', 'Diretório', 'Directorio', 'Verzeichnis'],
  ['same name', 'одинаковое имя', 'однакове ім’я', 'аднолькавае імя', 'ta sama nazwa', 'mesmo nome', 'mismo nombre', 'gleicher Name'],
  ['same size', 'одинаковый размер', 'однаковий розмір', 'аднолькавы памер', 'ten sam rozmiar', 'mesmo tamanho', 'mismo tamaño', 'gleiche Größe'],
  ['same contents', 'одинаковое содержимое', 'однаковий вміст', 'аднолькавае змесціва', 'ta sama zawartość', 'mesmo conteúdo', 'mismo contenido', 'gleicher Inhalt'],
  ['Date between:', 'Дата между:', 'Дата між:', 'Дата паміж:', 'Data od-do:', 'Data entre:', 'Fecha entre:', 'Datum zwischen:'],
  ['Not older than:', 'Не старше:', 'Не старіше:', 'Не старэй:', 'Nie starsze niż:', 'Não mais antigo que:', 'No más antiguo que:', 'Nicht älter als:'],
  ['Older than:', 'Старше:', 'Старіше:', 'Старэй:', 'Starsze niż:', 'Mais antigo que:', 'Más antiguo que:', 'Älter als:'],
  ['File size:', 'Размер файла:', 'Розмір файлу:', 'Памер файла:', 'Rozmiar pliku:', 'Tamanho do arquivo:', 'Tamaño de archivo:', 'Dateigröße:'],
  // ---- synchronize / misc
  ['Synchronize', 'Синхронизация', 'Синхронізація', 'Сінхранізацыя', 'Synchronizacja', 'Sincronizar', 'Sincronizar', 'Synchronisieren'],
  ['Synchronize Dirs', 'Синхронизация каталогов', 'Синхронізація каталогів', 'Сінхранізацыя каталогаў', 'Synchronizacja katalogów', 'Sincronizar diretórios', 'Sincronizar directorios', 'Verzeichnisse synchronisieren'],
  ['Synchronize Directories', 'Синхронизация каталогов', 'Синхронізація каталогів', 'Сінхранізацыя каталогаў', 'Synchronizacja katalogów', 'Sincronizar diretórios', 'Sincronizar directorios', 'Verzeichnisse synchronisieren'],
  ['Copy', 'Копировать', 'Копіювати', 'Капіраваць', 'Kopiuj', 'Copiar', 'Copiar', 'Kopieren'],
  ['Compare', 'Сравнить', 'Порівняти', 'Параўнаць', 'Porównaj', 'Comparar', 'Comparar', 'Vergleichen'],
  ['Press Compare.', 'Нажмите «Сравнить».', 'Натисніть «Порівняти».', 'Націсніце «Параўнаць».', 'Naciśnij „Porównaj”.', 'Pressione Comparar.', 'Pulse Comparar.', 'Auf „Vergleichen“ klicken.'],
  // ---- toolbar tooltips
  ['Reread source', 'Обновить', 'Оновити', 'Абнавіць', 'Odśwież', 'Atualizar', 'Actualizar', 'Aktualisieren'],
  ['Go back', 'Назад', 'Назад', 'Назад', 'Wstecz', 'Voltar', 'Atrás', 'Zurück'],
  ['Go forward', 'Вперёд', 'Вперед', 'Наперад', 'Dalej', 'Avançar', 'Adelante', 'Vorwärts'],
  ['Parent folder', 'Родительская папка', 'Батьківська тека', 'Бацькоўская папка', 'Folder nadrzędny', 'Pasta superior', 'Carpeta superior', 'Übergeordneter Ordner'],
  ['Home folder', 'Домашняя папка', 'Домашня тека', 'Хатняя папка', 'Folder domowy', 'Pasta pessoal', 'Carpeta personal', 'Home-Ordner'],
  ['Swap panels', 'Поменять панели', 'Поміняти панелі', 'Памяняць панэлі', 'Zamień panele', 'Trocar painéis', 'Intercambiar paneles', 'Panels tauschen'],
  ['Target = Source', 'Приёмник = Источник', 'Приймач = Джерело', 'Прыёмнік = Крыніца', 'Cel = Źródło', 'Destino = Origem', 'Destino = Origen', 'Ziel = Quelle'],
  ['New tab', 'Новая вкладка', 'Нова вкладка', 'Новая ўкладка', 'Nowa karta', 'Nova aba', 'Nueva pestaña', 'Neuer Tab'],
  ['Quick view panel', 'Панель быстрого просмотра', 'Панель швидкого перегляду', 'Панэль хуткага прагляду', 'Panel szybkiego podglądu', 'Painel de visualização rápida', 'Panel de vista rápida', 'Schnellansicht-Panel'],
  ['Thumbnail view', 'Режим миниатюр', 'Режим мініатюр', 'Рэжым мініяцюр', 'Widok miniatur', 'Modo de miniaturas', 'Vista de miniaturas', 'Vorschaubilder-Ansicht'],
  ['Directory hotlist', 'Избранные папки', 'Обрані теки', 'Абраныя папкі', 'Ulubione katalogi', 'Diretórios favoritos', 'Directorios favoritos', 'Verzeichnis-Favoriten'],
  ['Synology NAS', 'Synology NAS', 'Synology NAS', 'Synology NAS', 'Synology NAS', 'Synology NAS', 'Synology NAS', 'Synology NAS'],
  ['Search...', 'Поиск...', 'Пошук...', 'Пошук...', 'Szukaj...', 'Pesquisar...', 'Buscar...', 'Suchen...'],
  ['Hotkeys...', 'Горячие клавиши...', 'Гарячі клавіші...', 'Гарачыя клавішы...', 'Skróty klawiszowe...', 'Atalhos de teclado...', 'Atajos de teclado...', 'Tastenkürzel...'],
  ['Editor...', 'Редактор...', 'Редактор...', 'Рэдактар...', 'Edytor...', 'Editor...', 'Editor...', 'Editor...'],
  ['Configuration...', 'Настройки...', 'Налаштування...', 'Налады...', 'Konfiguracja...', 'Configuração...', 'Configuración...', 'Konfiguration...'],
  ['About', 'О программе', 'Про програму', 'Пра праграму', 'O programie', 'Sobre', 'Acerca de', 'Info'],
  ['About Alternate Commander...', 'О программе Alternate Commander...', 'Про програму Alternate Commander...', 'Пра праграму Alternate Commander...', 'O programie Alternate Commander...', 'Sobre o Alternate Commander...', 'Acerca de Alternate Commander...', 'Info zu Alternate Commander...'],
  ['Help', 'Справка', 'Довідка', 'Даведка', 'Pomoc', 'Ajuda', 'Ayuda', 'Hilfe'],
  ['Autostart Programs...', 'Автозагрузка...', 'Автозавантаження...', 'Аўтазагрузка...', 'Programy autostartu...', 'Programas de inicialização...', 'Programas de inicio...', 'Autostart-Programme...'],
  ['File index (fast search)...', 'Индекс файлов (быстрый поиск)...', 'Індекс файлів (швидкий пошук)...', 'Індэкс файлаў (хуткі пошук)...', 'Indeks plików (szybkie szukanie)...', 'Índice de arquivos (busca rápida)...', 'Índice de archivos (búsqueda rápida)...', 'Dateiindex (Schnellsuche)...'],
  ['Settings sync (Dropbox, Google Drive, folder)...', 'Синхронизация настроек (Dropbox, Google Drive, папка)...', 'Синхронізація налаштувань (Dropbox, Google Drive, тека)...', 'Сінхранізацыя налад (Dropbox, Google Drive, папка)...', 'Synchronizacja ustawień (Dropbox, Google Drive, folder)...', 'Sincronização de configurações (Dropbox, Google Drive, pasta)...', 'Sincronización de ajustes (Dropbox, Google Drive, carpeta)...', 'Einstellungen synchronisieren (Dropbox, Google Drive, Ordner)...'],
  ['Open in PuTTY', 'Открыть в PuTTY', 'Відкрити в PuTTY', 'Адкрыць у PuTTY', 'Otwórz w PuTTY', 'Abrir no PuTTY', 'Abrir en PuTTY', 'In PuTTY öffnen'],
  ['Background', 'В фоне', 'У фоні', 'У фоне', 'W tle', 'Em segundo plano', 'En segundo plano', 'Im Hintergrund'],
  ['F2 Queue', 'F2 Очередь', 'F2 Черга', 'F2 Чарга', 'F2 Kolejka', 'F2 Fila', 'F2 Cola', 'F2 Warteschlange'],
  ['Retrieve settings', 'Получить настройки', 'Отримати налаштування', 'Атрымаць налады', 'Pobierz ustawienia', 'Obter configurações', 'Obtener ajustes', 'Einstellungen abrufen'],
  ['Feed to listbox', 'В панель (список)', 'У панель (список)', 'У панэль (спіс)', 'Do panelu (lista)', 'Para o painel (lista)', 'Al panel (lista)', 'In Liste anzeigen'],
  ['Search in subdirectories:', 'Искать в подкаталогах:', 'Шукати в підкаталогах:', 'Шукаць у падкаталогах:', 'Szukaj w podkatalogach:', 'Procurar em subpastas:', 'Buscar en subcarpetas:', 'In Unterverzeichnissen suchen:'],
  ['Drives', 'Диски', 'Диски', 'Дыскі', 'Dyski', 'Unidades', 'Unidades', 'Laufwerke'],
  ['Choose the disks to search', 'Выбрать диски для поиска', 'Вибрати диски для пошуку', 'Выбраць дыскі для пошуку', 'Wybierz dyski do przeszukania', 'Escolher os discos para a busca', 'Elegir los discos para la búsqueda', 'Laufwerke für die Suche wählen'],
  ['Root folder', 'Корневая папка', 'Коренева тека', 'Каранёвая тэчка', 'Folder główny', 'Pasta raiz', 'Carpeta raíz', 'Stammordner'],
  ['Parent folder (Backspace)', 'Папка выше (Backspace)', 'Тека вище (Backspace)', 'Тэчка вышэй (Backspace)', 'Folder nadrzędny (Backspace)', 'Pasta acima (Backspace)', 'Carpeta superior (Backspace)', 'Übergeordneter Ordner (Backspace)'],
  ['Folder history', 'История папок', 'Історія тек', 'Гісторыя тэчак', 'Historia folderów', 'Histórico de pastas', 'Historial de carpetas', 'Ordnerverlauf'],
  ['Mark all newest duplicates', 'Отметить все новые дубликаты', 'Позначити всі новіші дублікати', 'Пазначыць усе навейшыя дублікаты', 'Zaznacz wszystkie nowsze duplikaty', 'Marcar todos os duplicados mais novos', 'Marcar todos los duplicados más nuevos', 'Alle neueren Duplikate markieren'],
  ['Mark all older duplicates', 'Отметить все старые дубликаты', 'Позначити всі старіші дублікати', 'Пазначыць усе старэйшыя дублікаты', 'Zaznacz wszystkie starsze duplikaty', 'Marcar todos os duplicados mais antigos', 'Marcar todos los duplicados más antiguos', 'Alle älteren Duplikate markieren'],
  ['In every group all files except the oldest one are marked', 'В каждой группе отмечаются все файлы, кроме самого старого', 'У кожній групі позначаються всі файли, крім найстарішого', 'У кожнай групе пазначаюцца ўсе файлы, акрамя самага старога', 'W każdej grupie zaznaczane są wszystkie pliki oprócz najstarszego', 'Em cada grupo são marcados todos os arquivos, menos o mais antigo', 'En cada grupo se marcan todos los archivos menos el más antiguo', 'In jeder Gruppe werden alle Dateien außer der ältesten markiert'],
  ['In every group all files except the newest one are marked', 'В каждой группе отмечаются все файлы, кроме самого нового', 'У кожній групі позначаються всі файли, крім найновішого', 'У кожнай групе пазначаюцца ўсе файлы, акрамя самага новага', 'W każdej grupie zaznaczane są wszystkie pliki oprócz najnowszego', 'Em cada grupo são marcados todos os arquivos, menos o mais novo', 'En cada grupo se marcan todos los archivos menos el más nuevo', 'In jeder Gruppe werden alle Dateien außer der neuesten markiert'],
  ['Developer mode (a window with the detailed log opens during sync, updates and archive work)', 'Режим разработчика (во время синхронизации, обновлений и работы с архивами открывается окно с подробным журналом)', 'Режим розробника (під час синхронізації, оновлень і роботи з архівами відкривається вікно з докладним журналом)', 'Рэжым распрацоўшчыка (падчас сінхранізацыі, абнаўленняў і працы з архівамі адкрываецца акно з падрабязным журналам)', 'Tryb programisty (podczas synchronizacji, aktualizacji i pracy z archiwami otwiera się okno ze szczegółowym dziennikiem)', 'Modo de desenvolvedor (uma janela com o registro detalhado abre durante a sincronização, atualizações e trabalho com arquivos)', 'Modo de desarrollador (durante la sincronización, las actualizaciones y el trabajo con archivos se abre una ventana con el registro detallado)', 'Entwicklermodus (bei Synchronisierung, Updates und Archivarbeit öffnet sich ein Fenster mit dem ausführlichen Protokoll)'],
  ['Display', 'Отображение', 'Відображення', 'Адлюстраванне', 'Wyświetlanie', 'Exibição', 'Visualización', 'Anzeige'],
  ['Operation', 'Операции', 'Операції', 'Аперацыі', 'Operacje', 'Operações', 'Operaciones', 'Vorgänge'],
  ['Copy/Delete', 'Копирование/удаление', 'Копіювання/видалення', 'Капіраванне/выдаленне', 'Kopiowanie/usuwanie', 'Copiar/Excluir', 'Copiar/Eliminar', 'Kopieren/Löschen'],
  ['Editor', 'Редактор', 'Редактор', 'Рэдактар', 'Edytor', 'Editor', 'Editor', 'Editor'],
  ['Hotkeys', 'Горячие клавиши', 'Гарячі клавіші', 'Гарачыя клавішы', 'Skróty klawiszowe', 'Atalhos de teclado', 'Atajos de teclado', 'Tastenkürzel'],
  ['Language', 'Язык', 'Мова', 'Мова', 'Język', 'Idioma', 'Idioma', 'Sprache'],
  ['Tools', 'Инструменты', 'Інструменти', 'Інструменты', 'Narzędzia', 'Ferramentas', 'Herramientas', 'Werkzeuge'],
  ['File index', 'Индекс файлов', 'Індекс файлів', 'Індэкс файлаў', 'Indeks plików', 'Índice de arquivos', 'Índice de archivos', 'Dateiindex'],
  ['Settings sync', 'Синхронизация настроек', 'Синхронізація налаштувань', 'Сінхранізацыя налад', 'Synchronizacja ustawień', 'Sincronização de configurações', 'Sincronización de ajustes', 'Einstellungen synchronisieren'],
  ['Updates', 'Обновления', 'Оновлення', 'Абнаўленні', 'Aktualizacje', 'Atualizações', 'Actualizaciones', 'Updates'],
  ['Move', 'Переместить', 'Перемістити', 'Перамясціць', 'Przenieś', 'Mover', 'Mover', 'Verschieben'],
  ['Delete (to the Recycle Bin)', 'Удалить (в Корзину)', 'Видалити (до Кошика)', 'Выдаліць (у Кошык)', 'Usuń (do Kosza)', 'Excluir (para a Lixeira)', 'Eliminar (a la Papelera)', 'Löschen (in den Papierkorb)'],
  ['Delete permanently', 'Удалить навсегда', 'Видалити назавжди', 'Выдаліць назаўсёды', 'Usuń na stałe', 'Excluir permanentemente', 'Eliminar permanentemente', 'Endgültig löschen'],
  ['Test archives', 'Проверить архивы', 'Перевірити архіви', 'Праверыць архівы', 'Testuj archiwa', 'Testar arquivos', 'Probar archivos', 'Archive prüfen'],
  ['Calculate occupied space', 'Подсчитать занятое место', 'Підрахувати зайняте місце', 'Падлічыць занятае месца', 'Oblicz zajęte miejsce', 'Calcular espaço ocupado', 'Calcular espacio ocupado', 'Belegten Platz berechnen'],
  ['File comment', 'Комментарий к файлу', 'Коментар до файлу', 'Каментарый да файла', 'Komentarz do pliku', 'Comentário do arquivo', 'Comentario del archivo', 'Dateikommentar'],
  ['Exit', 'Выход', 'Вихід', 'Выхад', 'Zakończ', 'Sair', 'Salir', 'Beenden'],
  ['Select the file and go down', 'Выделить файл и перейти вниз', 'Виділити файл і перейти вниз', 'Вылучыць файл і перайсці ўніз', 'Zaznacz plik i zejdź niżej', 'Selecionar o arquivo e descer', 'Seleccionar el archivo y bajar', 'Datei markieren und nach unten gehen'],
  ['Select in place (folders: calculate size)', 'Выделить на месте (для папок — подсчитать размер)', 'Виділити на місці (для тек — підрахувати розмір)', 'Вылучыць на месцы (для папак — падлічыць памер)', 'Zaznacz w miejscu (foldery: oblicz rozmiar)', 'Selecionar no lugar (pastas: calcular tamanho)', 'Seleccionar en el sitio (carpetas: calcular tamaño)', 'Am Ort markieren (Ordner: Größe berechnen)'],
  ['Select a group', 'Выделить группу', 'Виділити групу', 'Вылучыць групу', 'Zaznacz grupę', 'Selecionar um grupo', 'Seleccionar un grupo', 'Gruppe markieren'],
  ['Unselect a group', 'Снять выделение группы', 'Зняти виділення групи', 'Зняць вылучэнне групы', 'Odznacz grupę', 'Desmarcar um grupo', 'Deseleccionar un grupo', 'Markierung einer Gruppe aufheben'],
  ['Select files with the same extension', 'Выделить файлы с тем же расширением', 'Виділити файли з тим самим розширенням', 'Вылучыць файлы з такім жа пашырэннем', 'Zaznacz pliki z tym samym rozszerzeniem', 'Selecionar arquivos com a mesma extensão', 'Seleccionar archivos con la misma extensión', 'Dateien mit gleicher Endung markieren'],
  ['Unselect all', 'Снять всё выделение', 'Зняти все виділення', 'Зняць усё вылучэнне', 'Odznacz wszystko', 'Desmarcar tudo', 'Deseleccionar todo', 'Alle Markierungen aufheben'],
  ['Invert the selection', 'Инвертировать выделение', 'Інвертувати виділення', 'Інвертаваць вылучэнне', 'Odwróć zaznaczenie', 'Inverter a seleção', 'Invertir la selección', 'Markierung umkehren'],
  ['Other panel', 'Другая панель', 'Інша панель', 'Іншая панэль', 'Drugi panel', 'Outro painel', 'Otro panel', 'Anderes Panel'],
  ['Reread the folder', 'Перечитать папку', 'Перечитати теку', 'Перачытаць папку', 'Wczytaj folder ponownie', 'Ler a pasta novamente', 'Volver a leer la carpeta', 'Ordner neu einlesen'],
  ['Back', 'Назад', 'Назад', 'Назад', 'Wstecz', 'Voltar', 'Atrás', 'Zurück'],
  ['Forward', 'Вперёд', 'Уперед', 'Наперад', 'Do przodu', 'Avançar', 'Adelante', 'Vor'],
  ['Sort by name', 'Сортировать по имени', 'Сортувати за іменем', 'Сартаваць па імені', 'Sortuj według nazwy', 'Ordenar por nome', 'Ordenar por nombre', 'Nach Name sortieren'],
  ['Sort by extension', 'Сортировать по расширению', 'Сортувати за розширенням', 'Сартаваць па пашырэнні', 'Sortuj według rozszerzenia', 'Ordenar por extensão', 'Ordenar por extensión', 'Nach Endung sortieren'],
  ['Sort by date', 'Сортировать по дате', 'Сортувати за датою', 'Сартаваць па даце', 'Sortuj według daty', 'Ordenar por data', 'Ordenar por fecha', 'Nach Datum sortieren'],
  ['Sort by size', 'Сортировать по размеру', 'Сортувати за розміром', 'Сартаваць па памеры', 'Sortuj według rozmiaru', 'Ordenar por tamanho', 'Ordenar por tamaño', 'Nach Größe sortieren'],
  ['Close tab', 'Закрыть вкладку', 'Закрити вкладку', 'Закрыць укладку', 'Zamknij kartę', 'Fechar aba', 'Cerrar pestaña', 'Tab schließen'],
  ['Next tab', 'Следующая вкладка', 'Наступна вкладка', 'Наступная ўкладка', 'Następna karta', 'Próxima aba', 'Pestaña siguiente', 'Nächster Tab'],
  ['Previous tab', 'Предыдущая вкладка', 'Попередня вкладка', 'Папярэдняя ўкладка', 'Poprzednia karta', 'Aba anterior', 'Pestaña anterior', 'Vorheriger Tab'],
  ['Open the folder under the cursor in a new tab', 'Открыть папку под курсором в новой вкладке', 'Відкрити теку під курсором у новій вкладці', 'Адкрыць папку пад курсорам у новай укладцы', 'Otwórz folder pod kursorem w nowej karcie', 'Abrir a pasta sob o cursor em uma nova aba', 'Abrir la carpeta bajo el cursor en una pestaña nueva', 'Ordner unter dem Cursor in neuem Tab öffnen'],
  ['File name under the cursor into the command line', 'Имя файла под курсором в командную строку', 'Ім’я файлу під курсором у командний рядок', 'Імя файла пад курсорам у камандны радок', 'Nazwa pliku pod kursorem do wiersza poleceń', 'Nome do arquivo sob o cursor na linha de comando', 'Nombre del archivo bajo el cursor a la línea de comandos', 'Dateiname unter dem Cursor in die Befehlszeile'],
  ['Full path of the file into the command line', 'Полный путь файла в командную строку', 'Повний шлях файлу в командний рядок', 'Поўны шлях файла ў камандны радок', 'Pełna ścieżka pliku do wiersza poleceń', 'Caminho completo do arquivo na linha de comando', 'Ruta completa del archivo a la línea de comandos', 'Vollständiger Pfad der Datei in die Befehlszeile'],
  ['Open the menu', 'Открыть меню', 'Відкрити меню', 'Адкрыць меню', 'Otwórz menu', 'Abrir o menu', 'Abrir el menú', 'Menü öffnen'],
  ['Synology NAS connection', 'Подключение к Synology NAS', 'Підключення до Synology NAS', 'Падключэнне да Synology NAS', 'Połączenie z Synology NAS', 'Conexão com o Synology NAS', 'Conexión con Synology NAS', 'Verbindung zum Synology NAS'],
  ['SSH server connection', 'Подключение к SSH-серверу', 'Підключення до SSH-сервера', 'Падключэнне да SSH-сервера', 'Połączenie z serwerem SSH', 'Conexão com o servidor SSH', 'Conexión con el servidor SSH', 'Verbindung zum SSH-Server'],
  ['SSH: console / file list', 'SSH: консоль / список файлов', 'SSH: консоль / список файлів', 'SSH: кансоль / спіс файлаў', 'SSH: konsola / lista plików', 'SSH: console / lista de arquivos', 'SSH: consola / lista de archivos', 'SSH: Konsole / Dateiliste'],
  ['Music player: play / pause', 'Музыкальный плеер: пауза / воспроизведение', 'Музичний програвач: пауза / відтворення', 'Музычны прайгравальнік: паўза / прайграванне', 'Odtwarzacz muzyki: pauza / odtwarzanie', 'Player de música: pausa / reprodução', 'Reproductor de música: pausa / reproducir', 'Musikplayer: Pause / Wiedergabe'],
  ['Music player: next track', 'Музыкальный плеер: следующий трек', 'Музичний програвач: наступний трек', 'Музычны прайгравальнік: наступны трэк', 'Odtwarzacz muzyki: następny utwór', 'Player de música: próxima faixa', 'Reproductor de música: pista siguiente', 'Musikplayer: nächster Titel'],
  ['Music player: previous track', 'Музыкальный плеер: предыдущий трек', 'Музичний програвач: попередній трек', 'Музычны прайгравальнік: папярэдні трэк', 'Odtwarzacz muzyki: poprzedni utwór', 'Player de música: faixa anterior', 'Reproductor de música: pista anterior', 'Musikplayer: vorheriger Titel'],
  ['Selection', 'Выделение', 'Виділення', 'Вылучэнне', 'Zaznaczanie', 'Seleção', 'Selección', 'Markierung'],
  ['Tabs', 'Вкладки', 'Вкладки', 'Укладкі', 'Karty', 'Abas', 'Pestañas', 'Tabs'],
  ['Connecting and loading the folder...', 'Подключение и загрузка папки...', 'Підключення і завантаження теки...', 'Падключэнне і загрузка папкі...', 'Łączenie i wczytywanie folderu...', 'Conectando e carregando a pasta...', 'Conectando y cargando la carpeta...', 'Verbinden und Ordner laden...'],
  ['Password (encrypt):', 'Пароль (шифрование):', 'Пароль (шифрування):', 'Пароль (шыфраванне):', 'Hasło (szyfrowanie):', 'Senha (criptografia):', 'Contraseña (cifrado):', 'Passwort (Verschlüsselung):'],
  ['Repeat password:', 'Повторите пароль:', 'Повторіть пароль:', 'Паўтарыце пароль:', 'Powtórz hasło:', 'Repita a senha:', 'Repita la contraseña:', 'Passwort wiederholen:'],
  ['Encryption (AES-256): zip, 7z (the file names are hidden too) and rar. Leave empty for no encryption.', 'Шифрование (AES-256): zip, 7z (имена файлов тоже скрываются) и rar. Оставьте пустым, чтобы не шифровать.', 'Шифрування (AES-256): zip, 7z (імена файлів також приховуються) і rar. Залиште порожнім, щоб не шифрувати.', 'Шыфраванне (AES-256): zip, 7z (імёны файлаў таксама хаваюцца) і rar. Пакіньце пустым, каб не шыфраваць.', 'Szyfrowanie (AES-256): zip, 7z (nazwy plików też są ukryte) i rar. Zostaw puste, aby nie szyfrować.', 'Criptografia (AES-256): zip, 7z (os nomes dos arquivos também ficam ocultos) e rar. Deixe vazio para não criptografar.', 'Cifrado (AES-256): zip, 7z (los nombres de archivo también se ocultan) y rar. Déjelo vacío para no cifrar.', 'Verschlüsselung (AES-256): zip, 7z (Dateinamen werden ebenfalls verborgen) und rar. Leer lassen für keine Verschlüsselung.'],
  ['The two passwords are different.', 'Пароли не совпадают.', 'Паролі не збігаються.', 'Паролі не супадаюць.', 'Hasła się różnią.', 'As duas senhas são diferentes.', 'Las dos contraseñas son diferentes.', 'Die beiden Passwörter sind verschieden.'],
  ['Encryption works for zip, 7z and rar archives only. Choose one of them or clear the password.', 'Шифрование работает только для архивов zip, 7z и rar. Выберите один из них или очистите пароль.', 'Шифрування працює лише для архівів zip, 7z і rar. Виберіть один із них або очистьте пароль.', 'Шыфраванне працуе толькі для архіваў zip, 7z і rar. Выберыце адзін з іх або ачысціце пароль.', 'Szyfrowanie działa tylko dla archiwów zip, 7z i rar. Wybierz jeden z nich lub wyczyść hasło.', 'A criptografia funciona apenas para arquivos zip, 7z e rar. Escolha um deles ou limpe a senha.', 'El cifrado solo funciona con archivos zip, 7z y rar. Elija uno de ellos o borre la contraseña.', 'Die Verschlüsselung funktioniert nur für zip-, 7z- und rar-Archive. Wählen Sie eines davon oder löschen Sie das Passwort.'],
  ['Password', 'Пароль', 'Пароль', 'Пароль', 'Hasło', 'Senha', 'Contraseña', 'Passwort'],
  ['Move to archive (delete the files after packing)', 'Переместить в архив (удалить файлы после упаковки)', 'Перемістити в архів (видалити файли після пакування)', 'Перамясціць у архіў (выдаліць файлы пасля пакавання)', 'Przenieś do archiwum (usuń pliki po spakowaniu)', 'Mover para o arquivo (excluir os arquivos após compactar)', 'Mover al archivo (eliminar los archivos tras comprimir)', 'In Archiv verschieben (Dateien nach dem Packen löschen)'],
  ['Create separate archives, one per selected file/dir', 'Создать отдельные архивы, по одному на файл/папку', 'Створити окремі архіви, по одному на файл/теку', 'Стварыць асобныя архівы, па адным на файл/папку', 'Utwórz osobne archiwa, po jednym na plik/folder', 'Criar arquivos separados, um por arquivo/pasta', 'Crear archivos separados, uno por archivo/carpeta', 'Einzelne Archive erstellen, eines pro Datei/Ordner'],
  ['Encrypt', 'Зашифровать', 'Зашифрувати', 'Зашыфраваць', 'Szyfruj', 'Criptografar', 'Cifrar', 'Verschlüsseln'],
  ['Packer', 'Упаковщик', 'Пакувальник', 'Пакавальнік', 'Packer', 'Compactador', 'Compresor', 'Packer'],
  ['Compression rate:', 'Степень сжатия:', 'Ступінь стиснення:', 'Ступень сціскання:', 'Stopień kompresji:', 'Taxa de compressão:', 'Nivel de compresión:', 'Komprimierungsgrad:'],
  ['Type a password or clear the Encrypt box.', 'Введите пароль или снимите галочку «Зашифровать».', 'Введіть пароль або зніміть позначку «Зашифрувати».', 'Увядзіце пароль або здыміце адзнаку «Зашыфраваць».', 'Wpisz hasło lub odznacz pole „Szyfruj”.', 'Digite uma senha ou desmarque «Criptografar».', 'Escriba una contraseña o desmarque «Cifrar».', 'Geben Sie ein Passwort ein oder deaktivieren Sie „Verschlüsseln“.'],
  ['A .gz / .bz2 / .xz holds one file: select one file, or use "Create separate archives".', 'Файл .gz / .bz2 / .xz содержит один файл: выберите один файл или включите «Создать отдельные архивы».', 'Файл .gz / .bz2 / .xz містить один файл: виберіть один файл або ввімкніть «Створити окремі архіви».', 'Файл .gz / .bz2 / .xz змяшчае адзін файл: выберыце адзін файл або ўключыце «Стварыць асобныя архівы».', 'Plik .gz / .bz2 / .xz zawiera jeden plik: wybierz jeden plik lub użyj „Utwórz osobne archiwa”.', 'Um .gz / .bz2 / .xz contém um arquivo: selecione um arquivo ou use «Criar arquivos separados».', 'Un .gz / .bz2 / .xz contiene un archivo: seleccione uno o use «Crear archivos separados».', 'Eine .gz / .bz2 / .xz enthält eine Datei: wählen Sie eine Datei oder nutzen Sie „Einzelne Archive erstellen“.'],
  ['FTP / FTPS server...', 'FTP / FTPS сервер...', 'FTP / FTPS сервер...', 'FTP / FTPS сервер...', 'Serwer FTP / FTPS...', 'Servidor FTP / FTPS...', 'Servidor FTP / FTPS...', 'FTP- / FTPS-Server...'],
  ['WebDAV server...', 'WebDAV-сервер...', 'WebDAV-сервер...', 'WebDAV-сервер...', 'Serwer WebDAV...', 'Servidor WebDAV...', 'Servidor WebDAV...', 'WebDAV-Server...'],
  ['FTP / FTPS server', 'FTP / FTPS сервер', 'FTP / FTPS сервер', 'FTP / FTPS сервер', 'Serwer FTP / FTPS', 'Servidor FTP / FTPS', 'Servidor FTP / FTPS', 'FTP- / FTPS-Server'],
  ['WebDAV server', 'WebDAV-сервер', 'WebDAV-сервер', 'WebDAV-сервер', 'Serwer WebDAV', 'Servidor WebDAV', 'Servidor WebDAV', 'WebDAV-Server'],
  ['Security:', 'Защита:', 'Захист:', 'Абарона:', 'Zabezpieczenia:', 'Segurança:', 'Seguridad:', 'Sicherheit:'],
  ['FTP over TLS (explicit, recommended)', 'FTP поверх TLS (явный, рекомендуется)', 'FTP поверх TLS (явний, рекомендовано)', 'FTP праз TLS (яўны, рэкамендуецца)', 'FTP przez TLS (jawny, zalecane)', 'FTP sobre TLS (explícito, recomendado)', 'FTP sobre TLS (explícito, recomendado)', 'FTP über TLS (explizit, empfohlen)'],
  ['FTP over TLS (implicit, port 990)', 'FTP поверх TLS (неявный, порт 990)', 'FTP поверх TLS (неявний, порт 990)', 'FTP праз TLS (нязяўны, порт 990)', 'FTP przez TLS (niejawny, port 990)', 'FTP sobre TLS (implícito, porta 990)', 'FTP sobre TLS (implícito, puerto 990)', 'FTP über TLS (implizit, Port 990)'],
  ['Plain FTP (not encrypted)', 'Обычный FTP (без шифрования)', 'Звичайний FTP (без шифрування)', 'Звычайны FTP (без шыфравання)', 'Zwykły FTP (bez szyfrowania)', 'FTP simples (sem criptografia)', 'FTP simple (sin cifrado)', 'Einfaches FTP (unverschlüsselt)'],
  ['Anonymous login (e-mail address as password)', 'Анонимный вход (адрес e-mail как пароль)', 'Анонімний вхід (адреса e-mail як пароль)', 'Ананімны ўваход (адрас e-mail як пароль)', 'Logowanie anonimowe (adres e-mail jako hasło)', 'Login anônimo (e-mail como senha)', 'Acceso anónimo (correo electrónico como contraseña)', 'Anonyme Anmeldung (E-Mail-Adresse als Passwort)'],
  ['Remote folder:', 'Папка на сервере:', 'Тека на сервері:', 'Папка на серверы:', 'Folder zdalny:', 'Pasta remota:', 'Carpeta remota:', 'Remote-Ordner:'],
  ['Local folder:', 'Локальная папка:', 'Локальна тека:', 'Лакальная папка:', 'Folder lokalny:', 'Pasta local:', 'Carpeta local:', 'Lokaler Ordner:'],
  ['Keep alive:', 'Поддерживать связь:', 'Підтримувати зв’язок:', 'Падтрымліваць сувязь:', 'Podtrzymanie połączenia:', 'Manter conexão:', 'Mantener conexión:', 'Verbindung halten:'],
  ['After login:', 'После входа:', 'Після входу:', 'Пасля ўваходу:', 'Po zalogowaniu:', 'Após o login:', 'Después de iniciar sesión:', 'Nach der Anmeldung:'],
  ['SSH server (console + files)', 'SSH-сервер (консоль + файлы)', 'SSH-сервер (консоль + файли)', 'SSH-сервер (кансоль + файлы)', 'Serwer SSH (konsola + pliki)', 'Servidor SSH (console + arquivos)', 'Servidor SSH (consola + archivos)', 'SSH-Server (Konsole + Dateien)'],
  ['Music player: play the audio files of this folder / pause', 'Плеер: играть аудиофайлы этой папки / пауза', 'Плеєр: грати аудіофайли цієї теки / пауза', 'Плэер: іграць аўдыёфайлы гэтай папкі / паўза', 'Odtwarzacz: odtwórz pliki audio z folderu / pauza', 'Player: reproduzir os áudios desta pasta / pausar', 'Reproductor: reproducir los audios de esta carpeta / pausa', 'Player: Audiodateien dieses Ordners abspielen / Pause'],
  ['Find files', 'Поиск файлов', 'Пошук файлів', 'Пошук файлаў', 'Szukaj plików', 'Localizar arquivos', 'Buscar archivos', 'Dateien suchen'],
  ['Compare directories', 'Сравнить каталоги', 'Порівняти каталоги', 'Параўнаць каталогі', 'Porównaj katalogi', 'Comparar diretórios', 'Comparar directorios', 'Verzeichnisse vergleichen'],
  ['Synchronize directories', 'Синхронизировать каталоги', 'Синхронізувати каталоги', 'Сінхранізаваць каталогі', 'Synchronizuj katalogi', 'Sincronizar diretórios', 'Sincronizar directorios', 'Verzeichnisse synchronisieren'],
  ['Multi-rename tool', 'Групповое переименование', 'Групове перейменування', 'Групавое перайменаванне', 'Zmiana nazw wielu plików', 'Renomear em massa', 'Renombrar varios', 'Mehrfach umbenennen'],
  ['Select all', 'Выделить все', 'Виділити все', 'Вылучыць усё', 'Zaznacz wszystko', 'Selecionar tudo', 'Seleccionar todo', 'Alles auswählen'],
  ['Pack files (zip)', 'Упаковать файлы (zip)', 'Запакувати файли (zip)', 'Запакаваць файлы (zip)', 'Spakuj pliki (zip)', 'Compactar arquivos (zip)', 'Comprimir archivos (zip)', 'Dateien packen (zip)'],
  ['Unpack archive', 'Распаковать архив', 'Розпакувати архів', 'Распакаваць архіў', 'Rozpakuj archiwum', 'Descompactar arquivo', 'Descomprimir archivo', 'Archiv entpacken'],
  // ---- hints and short messages
  ['Ready.', 'Готово.', 'Готово.', 'Гатова.', 'Gotowe.', 'Pronto.', 'Listo.', 'Bereit.'],
  ['text, regular expression or hex bytes (de ad be ef)', 'текст, регулярное выражение или hex-байты (de ad be ef)', 'текст, регулярний вираз або hex-байти (de ad be ef)', 'тэкст, рэгулярны выраз або hex-байты (de ad be ef)', 'tekst, wyrażenie regularne lub bajty hex (de ad be ef)', 'texto, expressão regular ou bytes hex (de ad be ef)', 'texto, expresión regular o bytes hex (de ad be ef)', 'Text, regulärer Ausdruck oder Hex-Bytes (de ad be ef)'],
  ['Hex', 'Hex', 'Hex', 'Hex', 'Hex', 'Hex', 'Hex', 'Hex'],
  ['Stay signed in on this computer (saved, encrypted by the system)', 'Оставаться в системе на этом компьютере (хранится в зашифрованном виде)', 'Залишатися в системі на цьому комп’ютері (зберігається зашифрованим)', 'Заставацца ў сістэме на гэтым кампутары (захоўваецца зашыфраваным)', 'Pozostań zalogowany na tym komputerze (zaszyfrowane przez system)', 'Permanecer conectado neste computador (criptografado pelo sistema)', 'Mantener la sesión en este equipo (cifrada por el sistema)', 'Auf diesem Computer angemeldet bleiben (vom System verschlüsselt)'],
  ['Remember the password (encrypted by the system)', 'Запомнить пароль (хранится в зашифрованном виде)', 'Запам’ятати пароль (зберігається зашифрованим)', 'Запомніць пароль (захоўваецца зашыфраваным)', 'Zapamiętaj hasło (zaszyfrowane przez system)', 'Lembrar a senha (criptografada pelo sistema)', 'Recordar la contraseña (cifrada por el sistema)', 'Passwort merken (vom System verschlüsselt)'],
  ['Allow an untrusted certificate (self-signed)', 'Разрешить недоверенный сертификат (самоподписанный)', 'Дозволити недовірений сертифікат (самопідписаний)', 'Дазволіць недаверлівы сертыфікат (самападпісаны)', 'Zezwól na niezaufany certyfikat (z podpisem własnym)', 'Permitir certificado não confiável (autoassinado)', 'Permitir certificado no confiable (autofirmado)', 'Nicht vertrauenswürdiges Zertifikat erlauben (selbstsigniert)'],
  ['Process subfolders (apply to everything inside)', 'Обрабатывать вложенные папки (применить ко всему внутри)', 'Обробляти вкладені теки (застосувати до всього всередині)', 'Апрацоўваць укладзеныя папкі (прымяніць да ўсяго ўнутры)', 'Przetwarzaj podfoldery (zastosuj do całej zawartości)', 'Processar subpastas (aplicar a tudo dentro)', 'Procesar subcarpetas (aplicar a todo el contenido)', 'Unterordner einbeziehen (auf alles darin anwenden)'],
  ['Change date and time:', 'Изменить дату и время:', 'Змінити дату і час:', 'Змяніць дату і час:', 'Zmień datę i czas:', 'Alterar data e hora:', 'Cambiar fecha y hora:', 'Datum und Uhrzeit ändern:'],
  ['Create a separate checksum file for each file', 'Отдельный файл контрольной суммы для каждого файла', 'Окремий файл контрольної суми для кожного файлу', 'Асобны файл кантрольнай сумы для кожнага файла', 'Osobny plik sumy kontrolnej dla każdego pliku', 'Criar um arquivo de checksum para cada arquivo', 'Crear un archivo de suma por cada archivo', 'Eigene Prüfsummendatei für jede Datei'],
  ['Archive', 'Архив', 'Архів', 'Архіў', 'Archiwum', 'Arquivo', 'Archivo', 'Archiv'],
  ['System', 'Системный', 'Системний', 'Сістэмны', 'Systemowy', 'Sistema', 'Sistema', 'System'],
  ['Read-only', 'Только чтение', 'Лише читання', 'Толькі чытанне', 'Tylko do odczytu', 'Somente leitura', 'Solo lectura', 'Schreibgeschützt'],
  ['Disk', 'Диск', 'Диск', 'Дыск', 'Dysk', 'Disco', 'Disco', 'Laufwerk'],
  ['Import from WinSCP...', 'Импорт из WinSCP...', 'Імпорт з WinSCP...', 'Імпарт з WinSCP...', 'Importuj z WinSCP...', 'Importar do WinSCP...', 'Importar de WinSCP...', 'Aus WinSCP importieren...'],
  ['Import from WinSCP', 'Импорт из WinSCP', 'Імпорт з WinSCP', 'Імпарт з WinSCP', 'Import z WinSCP', 'Importar do WinSCP', 'Importar de WinSCP', 'Import aus WinSCP'],
  ['Import', 'Импорт', 'Імпорт', 'Імпарт', 'Importuj', 'Importar', 'Importar', 'Importieren'],
  ['Choose WinSCP.ini...', 'Выбрать WinSCP.ini...', 'Вибрати WinSCP.ini...', 'Выбраць WinSCP.ini...', 'Wybierz WinSCP.ini...', 'Escolher WinSCP.ini...', 'Elegir WinSCP.ini...', 'WinSCP.ini wählen...'],
  ['Settings in Dropbox...', 'Настройки в Dropbox...', 'Налаштування в Dropbox...', 'Налады ў Dropbox...', 'Ustawienia w Dropbox...', 'Configurações no Dropbox...', 'Ajustes en Dropbox...', 'Einstellungen in Dropbox...'],
  ['Settings in Dropbox', 'Настройки в Dropbox', 'Налаштування в Dropbox', 'Налады ў Dropbox', 'Ustawienia w Dropbox', 'Configurações no Dropbox', 'Ajustes en Dropbox', 'Einstellungen in Dropbox'],
  ['Dropbox account:', 'Аккаунт Dropbox:', 'Акаунт Dropbox:', 'Акаўнт Dropbox:', 'Konto Dropbox:', 'Conta do Dropbox:', 'Cuenta de Dropbox:', 'Dropbox-Konto:'],
  ['Keep the settings in Dropbox (sync at start and after changes)', 'Хранить настройки в Dropbox (синхронизация при запуске и после изменений)', 'Зберігати налаштування в Dropbox (синхронізація при запуску і після змін)', 'Захоўваць налады ў Dropbox (сінхранізацыя пры запуску і пасля змен)', 'Przechowuj ustawienia w Dropbox (synchronizacja przy starcie i po zmianach)', 'Manter as configurações no Dropbox (sincronizar ao iniciar e após alterações)', 'Mantener los ajustes en Dropbox (sincronizar al iniciar y tras cambios)', 'Einstellungen in Dropbox halten (Sync beim Start und nach Änderungen)'],
  ['Also keep passwords, logins and SSH key files (encrypted with a passphrase)', 'Хранить и пароли, входы и файлы SSH-ключей (шифруются парольной фразой)', 'Зберігати і паролі, входи та файли SSH-ключів (шифруються парольною фразою)', 'Захоўваць і паролі, уваходы і файлы SSH-ключоў (шыфруюцца парольнай фразай)', 'Przechowuj też hasła, logowania i pliki kluczy SSH (szyfrowane frazą)', 'Manter também senhas, logins e arquivos de chave SSH (criptografados com uma frase)', 'Guardar también contraseñas, accesos y archivos de clave SSH (cifrados con una frase)', 'Auch Passwörter, Logins und SSH-Schlüsseldateien halten (mit Passphrase verschlüsselt)'],
  ['Passphrase:', 'Парольная фраза:', 'Парольна фраза:', 'Парольная фраза:', 'Fraza hasła:', 'Frase secreta:', 'Frase de contraseña:', 'Passphrase:'],
  ['Sync now', 'Синхронизировать', 'Синхронізувати', 'Сінхранізаваць', 'Synchronizuj teraz', 'Sincronizar agora', 'Sincronizar ahora', 'Jetzt synchronisieren'],
  // ---- plugins (emulators)
  ['Plugins (emulators)...', 'Плагины (эмуляторы)...', 'Плагіни (емулятори)...', 'Плагіны (эмулятары)...', 'Wtyczki (emulatory)...', 'Plugins (emuladores)...', 'Complementos (emuladores)...', 'Plugins (Emulatoren)...'],
  ['Plugins', 'Плагины', 'Плагіни', 'Плагіны', 'Wtyczki', 'Plugins', 'Complementos', 'Plugins'],
  ['Run in Emulator...', 'Запустить в эмуляторе...', 'Запустити в емуляторі...', 'Запусціць у эмулятары...', 'Uruchom w emulatorze...', 'Executar no emulador...', 'Ejecutar en el emulador...', 'Im Emulator starten...'],
  ['Run in Emulator', 'Запуск в эмуляторе', 'Запуск в емуляторі', 'Запуск у эмулятары', 'Uruchamianie w emulatorze', 'Executar no emulador', 'Ejecutar en el emulador', 'Im Emulator starten'],
  ['Emulators are not part of the program: each one is downloaded from altcom.cc when you need it. Games are not included.', 'Эмуляторы не входят в программу: каждый скачивается с altcom.cc, когда он нужен. Игр в комплекте нет.', 'Емулятори не входять до програми: кожен завантажується з altcom.cc, коли він потрібен. Ігор у комплекті немає.', 'Эмулятары не ўваходзяць у праграму: кожны спампоўваецца з altcom.cc, калі ён патрэбны. Гульняў у камплекце няма.', 'Emulatory nie są częścią programu: każdy jest pobierany z altcom.cc, gdy jest potrzebny. Gier nie ma w zestawie.', 'Os emuladores não fazem parte do programa: cada um é baixado de altcom.cc quando você precisa dele. Os jogos não estão incluídos.', 'Los emuladores no forman parte del programa: cada uno se descarga de altcom.cc cuando lo necesita. Los juegos no están incluidos.', 'Die Emulatoren sind nicht Teil des Programms: Jeder wird bei Bedarf von altcom.cc heruntergeladen. Spiele sind nicht enthalten.'],
  ['This file is opened by an emulator that is a plugin. Download it from altcom.cc now?', 'Этот файл открывает эмулятор, который ставится как плагин. Скачать его с altcom.cc сейчас?', 'Цей файл відкриває емулятор, який встановлюється як плагін. Завантажити його з altcom.cc зараз?', 'Гэты файл адкрывае эмулятар, які ставіцца як плагін. Спампаваць яго з altcom.cc зараз?', 'Ten plik otwiera emulator, który jest wtyczką. Pobrać go teraz z altcom.cc?', 'Este arquivo é aberto por um emulador que é um plugin. Baixá-lo de altcom.cc agora?', 'Este archivo lo abre un emulador que es un complemento. ¿Descargarlo ahora de altcom.cc?', 'Diese Datei wird von einem Emulator geöffnet, der ein Plugin ist. Jetzt von altcom.cc herunterladen?'],
  ['Download the plugin', 'Загрузка плагина', 'Завантаження плагіна', 'Спампоўка плагіна', 'Pobieranie wtyczki', 'Baixando o plugin', 'Descarga del complemento', 'Plugin wird heruntergeladen'],
  ['Install from file...', 'Установить из файла...', 'Встановити з файлу...', 'Усталяваць з файла...', 'Zainstaluj z pliku...', 'Instalar de um arquivo...', 'Instalar desde un archivo...', 'Aus Datei installieren...'],
  ['BIOS folder', 'Папка BIOS', 'Папка BIOS', 'Папка BIOS', 'Folder BIOS', 'Pasta de BIOS', 'Carpeta de BIOS', 'BIOS-Ordner'],
  ['Select the plugin (zip)', 'Выберите плагин (zip)', 'Виберіть плагін (zip)', 'Выберыце плагін (zip)', 'Wybierz wtyczkę (zip)', 'Selecione o plugin (zip)', 'Seleccione el complemento (zip)', 'Plugin auswählen (zip)'],
  ['Copy the file to a local disk first.', 'Сначала скопируйте файл на локальный диск.', 'Спочатку скопіюйте файл на локальний диск.', 'Спачатку скапіруйце файл на лакальны дыск.', 'Najpierw skopiuj plik na dysk lokalny.', 'Copie primeiro o arquivo para um disco local.', 'Primero copie el archivo a un disco local.', 'Kopieren Sie die Datei zuerst auf ein lokales Laufwerk.'],
  ['No emulator knows this type of file.', 'Ни один эмулятор не знает такой тип файлов.', 'Жоден емулятор не знає такого типу файлів.', 'Ніводзін эмулятар не ведае такога тыпу файлаў.', 'Żaden emulator nie zna tego typu pliku.', 'Nenhum emulador conhece este tipo de arquivo.', 'Ningún emulador conoce este tipo de archivo.', 'Kein Emulator kennt diesen Dateityp.'],
  ['Download', 'Скачать', 'Завантажити', 'Спампаваць', 'Pobierz', 'Baixar', 'Descargar', 'Herunterladen'],
  ['Remove', 'Удалить', 'Видалити', 'Выдаліць', 'Usuń', 'Remover', 'Quitar', 'Entfernen'],
];

/** language chosen by the user (Configuration > Language...); English until a choice is made */
function i18nInitialLang() {
  try {
    const saved = JSON.parse(localStorage.getItem('lang') || 'null');
    if (saved && LANGS.some(([c]) => c === saved)) return saved;
  } catch { /* English */ }
  return 'en';
}
let LANG = i18nInitialLang();
I18N_ROWS.forEach((r) => r.push((typeof I18N_IT !== 'undefined' && I18N_IT[r[0]]) || r[0])); // the Italian column (i18n-it.js)
const I18N_DICT = new Map();
if (LANG !== 'en') {
  const col = I18N_COLS.indexOf(LANG);
  if (col >= 0) for (const r of I18N_ROWS) I18N_DICT.set(r[0], r[col + 1]);
}
if (I18N_DICT.has('Alt+F4 Exit')) I18N_DICT.set('Cmd+Q Exit', I18N_DICT.get('Alt+F4 Exit').replace('Alt+F4', 'Cmd+Q')); // the same button on a Mac
const I18N_WORDS = { // for the status line "n k / m k in a / b file(s), c / d dir(s)"
  ru: ['файл(ов)', 'каталог(ов)', 'в'], uk: ['файл(ів)', 'каталог(ів)', 'у'], be: ['файл(аў)', 'каталог(аў)', 'у'], pl: ['plik(ów)', 'katalog(ów)', 'w'],
  pt: ['arquivo(s)', 'diretório(s)', 'em'], es: ['archivo(s)', 'directorio(s)', 'en'], de: ['Datei(en)', 'Verz.', 'in'], it: ['file', 'cartella/e', 'in'],
};

/** translate one visible string; strings that are not in the dictionary stay as they are */
function tr(s) {
  if (LANG === 'en' || !s) return s;
  const hit = I18N_DICT.get(s);
  if (hit !== undefined) return hit;
  const t = s.trim();
  if (t !== s) { const h = I18N_DICT.get(t); if (h !== undefined) return s.replace(t, h); }
  const m = /^([✓▼▲\s]+)(.+)$/.exec(s); // "✓  Show toolbar", "▼ Name" (the sorted column)
  if (m && I18N_DICT.has(m[2])) return m[1] + I18N_DICT.get(m[2]);
  const k = /^(.+?) (\([^()]+\))$/.exec(t); // a tooltip with its shortcut: "Reread source (Ctrl+R)"
  if (k && I18N_DICT.has(k[1])) return I18N_DICT.get(k[1]) + ' ' + k[2];
  const st = /^([\d,]+) k \/ ([\d,]+) k in (\d+) \/ (\d+) file\(s\)(?:, (\d+) \/ (\d+) dir\(s\))?$/.exec(t); // status line of a panel
  if (st && I18N_WORDS[LANG]) { const w = I18N_WORDS[LANG]; return `${st[1]} k / ${st[2]} k ${w[2]} ${st[3]} / ${st[4]} ${w[0]}${st[5] !== undefined ? `, ${st[5]} / ${st[6]} ${w[1]}` : ''}`; }
  const msg = typeof trMsg === 'function' ? trMsg(t, LANG) : null; // messages with names and numbers (i18n-msg.js)
  if (msg !== null) return s.replace(t, () => msg);
  return s;
}

// containers whose text is data (file names, paths, results) and must never be translated
const I18N_SKIP = '.list, .pathbar, .tab, .s-list, .s-row, .nm, .nas-item, .xterm, .termbox, .v-line, .v-win, .e-ta, .qvbox, .df-body, .help-win .help-main, .help-win .help-toc, .d-doc, .d-xlsx, .d-pptx, .th-name, textarea, pre, code, .dlg-input, #cmd, #cmdprompt, .v-name, .space';
function i18nNode(n) {
  if (!n) return;
  if (n.nodeType === 3) {
    const p = n.parentElement;
    if (p && p.closest(I18N_SKIP)) return;
    const v = n.nodeValue;
    if (v && v.trim()) { const r = tr(v); if (r !== v) n.nodeValue = r; }
    return;
  }
  if (n.nodeType !== 1 || n.matches(I18N_SKIP) || n.closest(I18N_SKIP)) return;
  for (const a of ['title', 'placeholder']) { const v = n.getAttribute && n.getAttribute(a); if (v) { const r = tr(v); if (r !== v) n.setAttribute(a, r); } }
  if (n.tagName === 'OPTION' || n.tagName === 'BUTTON' || n.tagName === 'LABEL') { /* text nodes below are handled by the walk */ }
  for (const c of n.childNodes) i18nNode(c);
}

/** translates an element now and whatever is added to it later: the page, and every dialog that has a window of its own (dlgwin.js) */
function i18nWatch(root) {
  if (LANG === 'en' || !root) return;
  root.ownerDocument.documentElement.lang = LANG;
  let busy = false;
  const Observer = (root.ownerDocument.defaultView || window).MutationObserver;
  const mo = new Observer((muts) => {
    if (busy) return;
    busy = true;
    try {
      for (const m of muts) {
        if (m.type === 'characterData') i18nNode(m.target);
        else for (const n of m.addedNodes) i18nNode(n);
      }
    } finally { busy = false; }
  });
  i18nNode(root);
  mo.observe(root, { childList: true, subtree: true, characterData: true });
}
i18nWatch(document.body);

/** Configuration > Language... */
function openLanguageDialog() {
  if (modalCount > 0) return;
  const box = document.createElement('div');
  box.className = 'dlg';
  box.innerHTML = `<div class="dlg-title">${esc(LANG === 'ru' ? 'Язык' : LANG === 'uk' ? 'Мова' : LANG === 'be' ? 'Мова' : LANG === 'pl' ? 'Język' : LANG === 'pt' || LANG === 'es' ? 'Idioma' : LANG === 'de' ? 'Sprache' : LANG === 'it' ? 'Lingua' : 'Language')}</div>` +
    '<div class="dlg-body"><div class="lang-list">' + LANGS.map(([c, n]) => `<label class="lang-it"><input type="radio" name="lang" value="${c}"${c === LANG ? ' checked' : ''}> ${esc(n)}</label>`).join('') + '</div></div>' +
    '<div class="dlg-btns"><button class="primary lang-ok">OK</button><button class="lang-cancel">Cancel</button></div>';
  let close;
  const done = (ok) => {
    const v = box.querySelector('input:checked');
    close();
    if (ok && v && v.value !== LANG) { store.set('lang', v.value); location.reload(); } // store.set also marks the language for the settings sync
  };
  box.querySelector('.lang-ok').onclick = () => done(true);
  box.querySelector('.lang-cancel').onclick = () => done(false);
  box.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); done(false); } else if (e.key === 'Enter') { e.preventDefault(); done(true); } });
  close = openModal(box);
  box.querySelector('input:checked').focus();
}
