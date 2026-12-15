export type StikSoundErrorCode =
  | "unsupported-image"
  | "animated-webp-unsupported"
  | "unsupported-video"
  | "unsupported-audio"
  | "unsupported-codec"
  | "encode-failed"
  | "file-too-large"
  | "url-rejected"
  | "unsupported-social-resource"
  | "social-auth-required"
  | "import-cancelled"
  | "extractor-unavailable"
  | "ffmpeg-unavailable"
  | "remote-unavailable"
  | "trim-out-of-range"
  | "sticker-too-large"
  | "package-invalid"
  | "export-unsupported"
  | "microphone-denied"
  | "microphone-unavailable"
  | "camera-denied"
  | "camera-unavailable";

export type LocaleCode = "es" | "en" | "pt" | "fr" | "de" | "it" | "ru" | "zh" | "ar";

export const SUPPORTED_LOCALES: readonly LocaleCode[] = [
  "es",
  "en",
  "pt",
  "fr",
  "de",
  "it",
  "ru",
  "zh",
  "ar"
] as const;

export const LOCALE_NATIVE_NAMES: Record<LocaleCode, string> = {
  es: "Español",
  en: "English",
  pt: "Português",
  fr: "Français",
  de: "Deutsch",
  it: "Italiano",
  ru: "Русский",
  zh: "中文",
  ar: "العربية"
};

export function detectLocale(rawLang?: string): LocaleCode {
  const normalized = (rawLang ?? "").trim().toLowerCase();
  if (!normalized) return "en";
  const prefix = normalized.split(/[-_]/)[0] ?? "";
  if ((SUPPORTED_LOCALES as readonly string[]).includes(prefix)) {
    return prefix as LocaleCode;
  }
  return "en";
}

export interface LocalizedErrorCopy {
  title: string;
  action: string;
}

export const ERROR_CATALOG: Record<StikSoundErrorCode, Record<LocaleCode, LocalizedErrorCopy>> = {
  "unsupported-image": {
    es: {
      title: "Este archivo no es una imagen compatible (usa PNG, WebP, JPG o GIF).",
      action: "Pega otra imagen con Ctrl+V/Cmd+V o arrastra un PNG o GIF."
    },
    en: {
      title: "This file is not a supported image (use PNG, WebP, JPG, or GIF).",
      action: "Paste another image or drop a PNG or GIF file."
    },
    pt: {
      title: "Este arquivo não é uma imagem compatível (use PNG, WebP, JPG ou GIF).",
      action: "Cole outra imagem com Ctrl+V/Cmd+V ou arraste um arquivo PNG ou GIF."
    },
    fr: {
      title: "Ce fichier n'est pas une image compatible (utilisez PNG, WebP, JPG ou GIF).",
      action: "Collez une autre image ou déposez un fichier PNG ou GIF."
    },
    de: {
      title: "Diese Datei ist kein unterstütztes Bild (nutze PNG, WebP, JPG oder GIF).",
      action: "Füge ein anderes Bild ein oder ziehe eine PNG- oder GIF-Datei hierher."
    },
    it: {
      title: "Questo file non è un'immagine supportata (usa PNG, WebP, JPG o GIF).",
      action: "Incolla un'altra immagine o trascina un file PNG o GIF."
    },
    ru: {
      title: "Этот файл не является поддерживаемым изображением (используйте PNG, WebP, JPG или GIF).",
      action: "Вставьте другое изображение или перетащите файл PNG или GIF."
    },
    zh: {
      title: "此文件不是受支持的图片格式（请使用 PNG、WebP、JPG 或 GIF）。",
      action: "请粘贴另一张图片或拖入 PNG 或 GIF 文件。"
    },
    ar: {
      title: "هذا الملف ليس صورة مدعومة (استخدم PNG أو WebP أو JPG أو GIF).",
      action: "الصق صورة أخرى أو اسحب ملف PNG أو GIF."
    }
  },
  "animated-webp-unsupported": {
    es: {
      title: "Un sticker animado (GIF o video) no se puede exportar como WebP estático.",
      action: "Descarga el video MP4/WebM (5 s o 10 s), o elige el paquete ZIP para usar el primer fotograma."
    },
    en: {
      title: "An animated sticker (GIF or video) cannot be exported as a static WebP.",
      action: "Download the MP4/WebM video (5s or 10s), or choose the ZIP bundle to use the first frame."
    },
    pt: {
      title: "Um sticker animado (GIF ou vídeo) não pode ser exportado como WebP estático.",
      action: "Baixe o vídeo MP4/WebM (5 s ou 10 s) ou escolha o pacote ZIP para usar o primeiro quadro."
    },
    fr: {
      title: "Un sticker animé (GIF ou vidéo) ne peut pas être exporté en WebP statique.",
      action: "Téléchargez la vidéo MP4/WebM (5 s ou 10 s), ou choisissez l'archive ZIP pour utiliser la première image."
    },
    de: {
      title: "Ein animierter Sticker (GIF oder Video) kann nicht als statisches WebP exportiert werden.",
      action: "Lade das MP4-/WebM-Video (5 s oder 10 s) herunter oder wähle das ZIP-Paket für das erste Bild."
    },
    it: {
      title: "Uno sticker animato (GIF o video) non può essere esportato come WebP statico.",
      action: "Scarica il video MP4/WebM (5 s o 10 s), oppure scegli il pacchetto ZIP per usare il primo fotogramma."
    },
    ru: {
      title: "Анимированный стикер (GIF или видео) нельзя экспортировать как статичный WebP.",
      action: "Скачайте видео MP4/WebM (5 с или 10 с) или выберите ZIP-пакет, чтобы использовать первый кадр."
    },
    zh: {
      title: "动态贴纸（GIF 或视频）无法导出为静态 WebP。",
      action: "请下载 MP4/WebM 视频（5 秒或 10 秒），或选择 ZIP 项目包以使用首帧图像。"
    },
    ar: {
      title: "لا يمكن تصدير الملصق المتحرك (GIF أو فيديو) كملصق WebP ثابت.",
      action: "نزّل فيديو MP4/WebM (5 أو 10 ثوانٍ)، أو اختر حزمة ZIP لاستخدام الإطار الأول."
    }
  },
  "unsupported-audio": {
    es: {
      title: "No se pudo leer este audio o el formato no es compatible.",
      action: "Usa un archivo MP3, WAV, OGG, M4A o pega un enlace válido de MyInstants."
    },
    en: {
      title: "Could not decode this audio or the format is unsupported.",
      action: "Use an MP3, WAV, OGG, M4A file or paste a valid MyInstants link."
    },
    pt: {
      title: "Não foi possível ler este áudio ou o formato não é compatível.",
      action: "Use um arquivo MP3, WAV, OGG, M4A ou cole um link válido do MyInstants."
    },
    fr: {
      title: "Impossible de décoder cet audio ou format non pris en charge.",
      action: "Utilisez un fichier MP3, WAV, OGG, M4A ou collez un lien MyInstants valide."
    },
    de: {
      title: "Dieses Audio konnte nicht gelesen werden oder das Format wird nicht unterstützt.",
      action: "Verwende eine MP3-, WAV-, OGG-, M4A-Datei oder füge einen gültigen MyInstants-Link ein."
    },
    it: {
      title: "Impossibile decodificare questo audio o formato non supportato.",
      action: "Usa un file MP3, WAV, OGG, M4A o incolla un link MyInstants valido."
    },
    ru: {
      title: "Не удалось декодировать аудио или формат не поддерживается.",
      action: "Используйте файл MP3, WAV, OGG, M4A или вставьте корректную ссылку MyInstants."
    },
    zh: {
      title: "无法解码此音频或格式不受支持。",
      action: "请使用 MP3、WAV、OGG、M4A 文件或粘贴有效的 MyInstants 链接。"
    },
    ar: {
      title: "تعذرت قراءة هذا الملف الصوتي أو أن الصيغة غير مدعومة.",
      action: "استخدم ملف MP3 أو WAV أو OGG أو M4A أو الصق رابط MyInstants صالحًا."
    }
  },
  "unsupported-codec": {
    es: {
      title: "Este navegador no puede codificar el video o audio con los códecs disponibles.",
      action: "Descarga el paquete .stiksound.zip y ábrelo en la app de escritorio StikSound."
    },
    en: {
      title: "This browser build cannot encode this clip with its available codecs.",
      action: "Download the .stiksound.zip package and open it in the StikSound desktop app."
    },
    pt: {
      title: "Este navegador não consegue codificar o vídeo ou áudio com os codecs disponíveis.",
      action: "Baixe o pacote .stiksound.zip e abra-o no app de desktop StikSound."
    },
    fr: {
      title: "Ce navigateur ne peut pas encoder ce clip avec ses codecs disponibles.",
      action: "Téléchargez le paquet .stiksound.zip et ouvrez-le dans l'application bureau StikSound."
    },
    de: {
      title: "Dieser Browser kann den Clip mit den verfügbaren Codecs nicht kodieren.",
      action: "Lade das .stiksound.zip-Paket herunter und öffne es in der StikSound-Desktop-App."
    },
    it: {
      title: "Questo browser non può codificare il clip con i codec disponibili.",
      action: "Scarica il pacchetto .stiksound.zip e aprilo nell'app desktop StikSound."
    },
    ru: {
      title: "Этот браузер не может закодировать клип доступными кодеками.",
      action: "Скачайте пакет .stiksound.zip и откройте его в настольном приложении StikSound."
    },
    zh: {
      title: "当前浏览器无法使用可用编解码器编码此片段。",
      action: "请下载 .stiksound.zip 项目包并在 StikSound 桌面应用中打开。"
    },
    ar: {
      title: "لا يستطيع هذا المتصفح ترميز المقطع باستخدام برامج الترميز المتوفرة.",
      action: "نزّل حزمة .stiksound.zip وافتحها في تطبيق سطح المكتب StikSound."
    }
  },
  "encode-failed": {
    es: {
      title: "Ocurrió un error al generar el archivo final.",
      action: "Intenta cambiar el formato de salida en ⋯ o reintenta con otro archivo."
    },
    en: {
      title: "Failed while encoding the output file.",
      action: "Try switching the export format in ⋯ or retry with another input."
    },
    pt: {
      title: "Ocorreu um erro ao gerar o arquivo final.",
      action: "Tente alterar o formato de saída em ⋯ ou tente novamente com outro arquivo."
    },
    fr: {
      title: "Échec de l'encodage du fichier de sortie.",
      action: "Essayez de changer le format d'export dans ⋯ ou réessayez avec un autre fichier."
    },
    de: {
      title: "Fehler beim Kodieren der Ausgabedatei.",
      action: "Wechsle das Exportformat unter ⋯ oder versuche es mit einer anderen Datei."
    },
    it: {
      title: "Errore durante la codifica del file finale.",
      action: "Prova a cambiare formato di esportazione in ⋯ o riprova con un altro file."
    },
    ru: {
      title: "Не удалось закодировать итоговый файл.",
      action: "Попробуйте сменить формат экспорта в ⋯ или используйте другой файл."
    },
    zh: {
      title: "生成输出文件时发生编码错误。",
      action: "请尝试在 ⋯ 中切换导出格式，或换一个输入文件重试。"
    },
    ar: {
      title: "حدث خطأ أثناء ترميز الملف النهائي.",
      action: "جرّب تغيير صيغة التصدير من ⋯ أو أعد المحاولة بملف آخر."
    }
  },
  "unsupported-video": {
    es: {
      title: "Este video no se pudo abrir aquí.",
      action: "Prueba con un video MP4 o uno grabado con la cámara del teléfono."
    },
    en: {
      title: "This video could not be opened here.",
      action: "Try an MP4 video or one recorded with your phone camera."
    },
    pt: {
      title: "Não foi possível abrir este vídeo aqui.",
      action: "Tente um vídeo MP4 ou um gravado com a câmera do celular."
    },
    fr: {
      title: "Impossible d'ouvrir cette vidéo ici.",
      action: "Essayez une vidéo MP4 ou une vidéo filmée avec votre téléphone."
    },
    de: {
      title: "Dieses Video konnte hier nicht geöffnet werden.",
      action: "Versuche ein MP4-Video oder eines von deiner Handykamera."
    },
    it: {
      title: "Impossibile aprire questo video qui.",
      action: "Prova con un video MP4 o registrato con la fotocamera del telefono."
    },
    ru: {
      title: "Не удалось открыть это видео.",
      action: "Попробуйте видео в формате MP4 или снятое на камеру телефона."
    },
    zh: {
      title: "无法在此处打开此视频。",
      action: "请尝试使用 MP4 视频或手机相机拍摄的视频。"
    },
    ar: {
      title: "تعذر فتح هذا الفيديو هنا.",
      action: "جرّب فيديو بصيغة MP4 أو مقطعًا مسجلاً بكاميرا الهاتف."
    }
  },
  "file-too-large": {
    es: {
      title: "El archivo supera el límite permitido (20 MB imagen / 100 MB o 60 s video / 25 MB o 3 min audio).",
      action: "Usa un archivo más liviano o recórtalo previamente."
    },
    en: {
      title: "File exceeds the allowed size or duration limit (20 MB image / 100 MB or 60 s video / 25 MB or 3 min audio).",
      action: "Use a smaller file or trim it externally first."
    },
    pt: {
      title: "O arquivo excede o limite permitido (20 MB imagem / 100 MB ou 60 s vídeo / 25 MB ou 3 min áudio).",
      action: "Use um arquivo menor ou corte-o antes."
    },
    fr: {
      title: "Le fichier dépasse la limite autorisée (20 Mo image / 100 Mo ou 60 s vidéo / 25 Mo ou 3 min audio).",
      action: "Utilisez un fichier plus léger ou découpez-le au préalable."
    },
    de: {
      title: "Die Datei überschreitet das Limit (20 MB Bild / 100 MB oder 60 s Video / 25 MB oder 3 Min. Audio).",
      action: "Verwende eine kleinere Datei oder schneide sie vorher zu."
    },
    it: {
      title: "Il file supera il limite consentito (20 MB immagine / 100 MB o 60 s video / 25 MB o 3 min audio).",
      action: "Usa un file più leggero o taglialo prima."
    },
    ru: {
      title: "Файл превышает допустимый предел (20 МБ фото / 100 МБ или 60 с видео / 25 МБ или 3 мин аудио).",
      action: "Используйте файл меньшего размера или обрежьте его заранее."
    },
    zh: {
      title: "文件超出允许的大小或时长限制（图片 20 MB / 视频 100 MB 或 60 秒 / 音频 25 MB 或 3 分钟）。",
      action: "请使用更小的文件或先在外部裁剪。"
    },
    ar: {
      title: "يتجاوز الملف الحد المسموح به (20 م.ب للصورة / 100 م.ب أو 60 ث للفيديو / 25 م.ب أو 3 د للصوت).",
      action: "استخدم ملفًا أصغر حجمًا أو قم بقصه مسبقًا."
    }
  },
  "url-rejected": {
    es: {
      title: "Enlace rechazado por seguridad: solo se permiten URLs HTTPS válidas.",
      action: "Copia un enlace válido de Instagram, TikTok o MyInstants e inténtalo de nuevo."
    },
    en: {
      title: "URL rejected by security policy: only valid HTTPS links are allowed.",
      action: "Copy a valid Instagram, TikTok, or MyInstants link and try again."
    },
    pt: {
      title: "Link rejeitado por segurança: apenas URLs HTTPS válidos são permitidos.",
      action: "Copie um link válido do Instagram, TikTok ou MyInstants e tente novamente."
    },
    fr: {
      title: "URL rejetée par sécurité : seuls les liens HTTPS valides sont autorisés.",
      action: "Copiez un lien Instagram, TikTok ou MyInstants valide et réessayez."
    },
    de: {
      title: "URL aus Sicherheitsgründen abgelehnt: Nur gültige HTTPS-Links sind erlaubt.",
      action: "Kopiere einen gültigen Instagram-, TikTok- oder MyInstants-Link und versuche es erneut."
    },
    it: {
      title: "URL rifiutato per sicurezza: sono consentiti solo link HTTPS validi.",
      action: "Copia un link Instagram, TikTok o MyInstants valido e riprova."
    },
    ru: {
      title: "Ссылка отклонена политикой безопасности: разрешены только корректные HTTPS-ссылки.",
      action: "Скопируйте корректную ссылку Instagram, TikTok или MyInstants и повторите попытку."
    },
    zh: {
      title: "出于安全策略已拒绝该链接：仅允许有效的 HTTPS 链接。",
      action: "请复制有效的 Instagram、TikTok 或 MyInstants 链接后重试。"
    },
    ar: {
      title: "تم رفض الرابط لأسباب أمنية: يُسمح فقط بروابط HTTPS صالحة.",
      action: "انسخ رابط Instagram أو TikTok أو MyInstants صالحًا وحاول مرة أخرى."
    }
  },
  "unsupported-social-resource": {
    es: {
      title: "Este tipo de enlace de Instagram o TikTok no contiene un video público compatible (ej. historias, fotos o transmisiones en vivo).",
      action: "Pega un enlace de Reel/video público o importa el archivo de video desde tu dispositivo."
    },
    en: {
      title: "This Instagram or TikTok link is not a supported public video (e.g. stories, photo slideshows, or live streams).",
      action: "Paste a public Reel or video link, or import a local video file from your device."
    },
    pt: {
      title: "Este link do Instagram ou TikTok não é um vídeo público compatível (ex.: stories, fotos ou lives).",
      action: "Cole um link público de Reel/vídeo ou importe um arquivo de vídeo local."
    },
    fr: {
      title: "Ce lien Instagram ou TikTok ne correspond pas à une vidéo publique prise en charge (stories, photos ou directs).",
      action: "Collez un lien public de Reel/vidéo ou importez un fichier vidéo local."
    },
    de: {
      title: "Dieser Instagram- oder TikTok-Link ist kein unterstütztes öffentliches Video (z. B. Stories, Fotobeiträge oder Livestreams).",
      action: "Füge einen öffentlichen Reel-/Videolink ein oder importiere eine lokale Videodatei."
    },
    it: {
      title: "Questo link Instagram o TikTok non è un video pubblico supportato (es. storie, foto o dirette).",
      action: "Incolla un link pubblico di Reel/video o importa un file video locale."
    },
    ru: {
      title: "Эта ссылка Instagram или TikTok не является поддерживаемым публичным видео (истории, фото или эфиры).",
      action: "Вставьте публичную ссылку на Reel/видео или импортируйте локальный видеофайл."
    },
    zh: {
      title: "此 Instagram 或 TikTok 链接不是受支持的公开视频（如快拍、图片轮播或直播）。",
      action: "请粘贴公开的 Reel/视频链接，或从设备导入本地视频文件。"
    },
    ar: {
      title: "رابط Instagram أو TikTok هذا ليس فيديو عامًا مدعومًا (مثل القصص أو الصور أو البث المباشر).",
      action: "الصق رابط فيديو/Reel عام أو استورد ملف فيديو محلي من جهازك."
    }
  },
  "social-auth-required": {
    es: {
      title: "Este video es privado, tiene restricción de edad o la plataforma pidió iniciar sesión.",
      action: "StikSound no captura tus contraseñas ni cookies. Descarga el video tú mismo e impórtalo con «Video local»."
    },
    en: {
      title: "This video is private, age-restricted, or requires platform sign-in.",
      action: "StikSound does not extract browser cookies or bypass login walls. Import a local video file instead."
    },
    pt: {
      title: "Este vídeo é privado, restrito por idade ou exige login na plataforma.",
      action: "O StikSound não coleta cookies nem ignora login. Importe o vídeo usando «Vídeo local»."
    },
    fr: {
      title: "Cette vidéo est privée, soumise à une limite d'âge ou nécessite une connexion.",
      action: "StikSound ne contourne pas l'authentification. Importez un fichier vidéo local à la place."
    },
    de: {
      title: "Dieses Video ist privat, altersbeschränkt oder erfordert eine Anmeldung.",
      action: "StikSound umgeht keine Anmeldesperren und liest keine Browser-Cookies aus. Importiere stattdessen eine lokale Videodatei."
    },
    it: {
      title: "Questo video è privato, con limiti d'età o richiede l'accesso alla piattaforma.",
      action: "StikSound non legge cookie del browser né aggira il login. Importa un file video locale."
    },
    ru: {
      title: "Это видео приватное, имеет возрастные ограничения или требует входа в аккаунт.",
      action: "StikSound не извлекает cookie браузера и не обходит авторизацию. Импортируйте локальный видеофайл."
    },
    zh: {
      title: "此视频为私密内容、有年龄限制或需要平台登录。",
      action: "StikSound 不会提取浏览器 Cookie 或绕过登录限制，请改用本地视频文件导入。"
    },
    ar: {
      title: "هذا الفيديو خاص أو مقيد بالعمر أو يتطلب تسجيل الدخول في المنصة.",
      action: "لا يستخرج StikSound ملفات تعريف الارتباط ولا يتجاوز تسجيل الدخول. استورد ملف فيديو محلي بدلاً من ذلك."
    }
  },
  "import-cancelled": {
    es: {
      title: "Importación cancelada.",
      action: "Todos los archivos temporales se eliminaron correctamente."
    },
    en: {
      title: "Import cancelled.",
      action: "All temporary files were cleaned up."
    },
    pt: {
      title: "Importação cancelada.",
      action: "Todos os arquivos temporários foram removidos."
    },
    fr: {
      title: "Importation annulée.",
      action: "Tous les fichiers temporaires ont été supprimés."
    },
    de: {
      title: "Import abgebrochen.",
      action: "Alle temporären Dateien wurden bereinigt."
    },
    it: {
      title: "Importazione annullata.",
      action: "Tutti i file temporanei sono stati rimossi."
    },
    ru: {
      title: "Импорт отменён.",
      action: "Все временные файлы очищены."
    },
    zh: {
      title: "已取消导入。",
      action: "所有临时文件均已清理。"
    },
    ar: {
      title: "تم إلغاء الاستيراد.",
      action: "تم تنظيف جميع الملفات المؤقتة."
    }
  },
  "extractor-unavailable": {
    es: {
      title: "El motor opcional de enlaces sociales (yt-dlp) no está instalado todavía.",
      action: "Instálalo con un clic desde el cuadro de importación o elige un archivo de video local."
    },
    en: {
      title: "The optional social link engine (yt-dlp) is not installed yet.",
      action: "Install it with one click from the import dialog or choose a local video file."
    },
    pt: {
      title: "O mecanismo opcional de links sociais (yt-dlp) ainda não está instalado.",
      action: "Instale com um clique no diálogo de importação ou escolha um vídeo local."
    },
    fr: {
      title: "Le moteur optionnel de liens sociaux (yt-dlp) n'est pas encore installé.",
      action: "Installez-le en un clic depuis la fenêtre d'import ou choisissez une vidéo locale."
    },
    de: {
      title: "Die optionale Social-Link-Engine (yt-dlp) ist noch nicht installiert.",
      action: "Installiere sie per Klick im Importdialog oder wähle eine lokale Videodatei."
    },
    it: {
      title: "Il motore opzionale per i link social (yt-dlp) non è ancora installato.",
      action: "Installalo con un clic dalla finestra di importazione o scegli un video locale."
    },
    ru: {
      title: "Дополнительный модуль загрузки ссылок (yt-dlp) ещё не установлен.",
      action: "Установите его в окне импорта или выберите локальный видеофайл."
    },
    zh: {
      title: "尚未安装可选的社交链接解析引擎（yt-dlp）。",
      action: "请在导入弹窗中一键安装，或直接选择本地视频文件。"
    },
    ar: {
      title: "محرك الروابط الاجتماعية الاختياري (yt-dlp) غير مثبّت بعد.",
      action: "ثبّته بنقرة واحدة من نافذة الاستيراد أو اختر ملف فيديو محلي."
    }
  },
  "ffmpeg-unavailable": {
    es: {
      title: "Falta el motor de video (FFmpeg/FFprobe) en este equipo.",
      action: "En Windows pulsa Instalar arriba; en macOS instálalo con `brew install ffmpeg` o configura STIKSOUND_FFMPEG."
    },
    en: {
      title: "The video engine (FFmpeg/FFprobe) is missing on this machine.",
      action: "On Windows click Install above; on macOS install it with `brew install ffmpeg` or set STIKSOUND_FFMPEG."
    },
    pt: {
      title: "O mecanismo de vídeo (FFmpeg/FFprobe) não está instalado neste computador.",
      action: "No Windows clique em Instalar acima; no macOS instale com `brew install ffmpeg` ou defina STIKSOUND_FFMPEG."
    },
    fr: {
      title: "Le moteur vidéo (FFmpeg/FFprobe) est introuvable sur cet ordinateur.",
      action: "Sous Windows, cliquez sur Installer ci-dessus ; sous macOS, installez-le avec `brew install ffmpeg` ou définissez STIKSOUND_FFMPEG."
    },
    de: {
      title: "Die Video-Engine (FFmpeg/FFprobe) fehlt auf diesem Computer.",
      action: "Klicke unter Windows oben auf Installieren; installiere FFmpeg unter macOS mit `brew install ffmpeg` oder setze STIKSOUND_FFMPEG."
    },
    it: {
      title: "Il motore video (FFmpeg/FFprobe) non è presente su questo computer.",
      action: "Su Windows fai clic su Installa sopra; su macOS installalo con `brew install ffmpeg` o imposta STIKSOUND_FFMPEG."
    },
    ru: {
      title: "Видеодвижок (FFmpeg/FFprobe) не найден на этом компьютере.",
      action: "В Windows нажмите «Установить» выше; в macOS установите через `brew install ffmpeg` или задайте STIKSOUND_FFMPEG."
    },
    zh: {
      title: "此设备上缺少视频引擎（FFmpeg/FFprobe）。",
      action: "Windows 请点击上方「安装」；macOS 请运行 `brew install ffmpeg` 或设置 STIKSOUND_FFMPEG。"
    },
    ar: {
      title: "محرك الفيديو (FFmpeg/FFprobe) غير موجود على هذا الجهاز.",
      action: "على Windows انقر على «تثبيت» أعلاه؛ على macOS ثبّته عبر `brew install ffmpeg` أو اضبط STIKSOUND_FFMPEG."
    }
  },
  "remote-unavailable": {
    es: {
      title: "No se pudo obtener el sonido desde MyInstants.",
      action: "Verifica tu conexión o que el sonido siga disponible, o usa un audio local."
    },
    en: {
      title: "Could not retrieve the sound from MyInstants.",
      action: "Check your connection or that the sound still exists, or drop a local audio file."
    },
    pt: {
      title: "Não foi possível obter o som do MyInstants.",
      action: "Verifique sua conexão ou se o som ainda existe, ou use um áudio local."
    },
    fr: {
      title: "Impossible de récupérer le son depuis MyInstants.",
      action: "Vérifiez votre connexion ou la disponibilité du son, ou utilisez un fichier local."
    },
    de: {
      title: "Der Ton konnte nicht von MyInstants geladen werden.",
      action: "Prüfe deine Verbindung oder ob der Sound noch existiert, oder nutze eine lokale Datei."
    },
    it: {
      title: "Impossibile recuperare l'audio da MyInstants.",
      action: "Controlla la connessione o che il suono sia disponibile, oppure usa un file locale."
    },
    ru: {
      title: "Не удалось загрузить звук с MyInstants.",
      action: "Проверьте подключение и доступность звука или используйте локальный аудиофайл."
    },
    zh: {
      title: "无法从 MyInstants 获取该声音。",
      action: "请检查网络连接或确认该声音仍可用，或改用本地音频文件。"
    },
    ar: {
      title: "تعذر جلب الصوت من MyInstants.",
      action: "تحقق من اتصالك أو من أن الصوت ما زال متاحًا، أو استخدم ملفًا صوتيًا محليًا."
    }
  },
  "trim-out-of-range": {
    es: {
      title: "El fragmento seleccionado debe durar entre 0.1 s y el máximo elegido (5 s o 10 s).",
      action: "Ajusta la barra de tiempo para que la selección quepa en 5 o 10 segundos."
    },
    en: {
      title: "The selected audio range must be between 0.1 s and the selected maximum (5 s or 10 s).",
      action: "Adjust the timeline so the selection fits within 5 or 10 seconds."
    },
    pt: {
      title: "O trecho selecionado deve durar entre 0,1 s e o máximo escolhido (5 s ou 10 s).",
      action: "Ajuste a barra de tempo para que a seleção caiba em 5 ou 10 segundos."
    },
    fr: {
      title: "La plage audio sélectionnée doit durer entre 0,1 s et le maximum choisi (5 s ou 10 s).",
      action: "Ajustez la barre de temps pour que la sélection tienne dans 5 ou 10 secondes."
    },
    de: {
      title: "Der ausgewählte Audiobereich muss zwischen 0,1 s und dem gewählten Maximum (5 s oder 10 s) liegen.",
      action: "Passe die Zeitleiste so an, dass die Auswahl in 5 oder 10 Sekunden passt."
    },
    it: {
      title: "Il frammento selezionato deve durare tra 0,1 s e il massimo scelto (5 s o 10 s).",
      action: "Regola la barra temporale affinché la selezione rientri in 5 o 10 secondi."
    },
    ru: {
      title: "Выбранный фрагмент должен длиться от 0,1 с до выбранного максимума (5 с или 10 с).",
      action: "Настройте шкалу времени так, чтобы фрагмент уложился в 5 или 10 секунд."
    },
    zh: {
      title: "所选音频片段的时长必须在 0.1 秒至所选上限（5 秒或 10 秒）之间。",
      action: "请调整时间轴，使所选范围在 5 秒或 10 秒以内。"
    },
    ar: {
      title: "يجب أن تتراوح مدة المقطع المحدد بين 0.1 ثانية والحد الأقصى المختار (5 أو 10 ثوانٍ).",
      action: "اضبط شريط الوقت بحيث يناسب التحديد 5 أو 10 ثوانٍ."
    }
  },
  "sticker-too-large": {
    es: {
      title: "El sticker WebP supera el límite de WhatsApp (100 KB estático / 500 KB y 10 s animado).",
      action: "Acorta el tramo (ej. 5 s), simplifica o haz zoom, o expórtalo como video."
    },
    en: {
      title: "The WebP sticker exceeds WhatsApp's limit (100 KB static / 500 KB & 10s animated).",
      action: "Shorten the clip (e.g. 5s), reduce motion/zoom, or export as a video."
    },
    pt: {
      title: "A figurinha WebP excede o limite do WhatsApp (100 KB estática / 500 KB e 10 s animada).",
      action: "Encurte o trecho (ex.: 5 s), reduza o zoom/movimento ou exporte como vídeo."
    },
    fr: {
      title: "Le sticker WebP dépasse la limite de WhatsApp (100 Ko fixe / 500 Ko et 10 s animé).",
      action: "Raccourcissez l'extrait (ex. 5 s), réduisez le mouvement/zoom ou exportez en vidéo."
    },
    de: {
      title: "Der WebP-Sticker überschreitet das WhatsApp-Limit (100 KB statisch / 500 KB & 10 s animiert).",
      action: "Kürze den Ausschnitt (z. B. 5 s), reduziere Bewegung/Zoom oder exportiere als Video."
    },
    it: {
      title: "Lo sticker WebP supera il limite di WhatsApp (100 KB statico / 500 KB e 10 s animato).",
      action: "Accorcia la clip (es. 5 s), riduci movimento/zoom o esporta come video."
    },
    ru: {
      title: "Стикер WebP превышает лимит WhatsApp (100 КБ статичный / 500 КБ и 10 с анимированный).",
      action: "Укоротите фрагмент (напр. 5 с), уменьшите масштаб/движение или экспортируйте как видео."
    },
    zh: {
      title: "WebP 贴纸超过了 WhatsApp 限制（静态 100 KB / 动态 500 KB 且 10 秒）。",
      action: "请缩短片段时长（如 5 秒）、减少画面变化/缩放，或导出为视频。"
    },
    ar: {
      title: "يتجاوز ملصق WebP حد واتساب (100 ك.ب ثابت / 500 ك.ب و10 ثوانٍ متحرك).",
      action: "قصّر المدة (مثلاً 5 ثوانٍ) أو قلّل الحركة/التكبير أو صدّر كفيديو."
    }
  },
  "package-invalid": {
    es: {
      title: "El paquete .stiksound.zip es inválido o contiene rutas inseguras.",
      action: "Verifica que sea un proyecto exportado por StikSound sin alteraciones."
    },
    en: {
      title: "The .stiksound.zip package is invalid or contains unsafe paths.",
      action: "Ensure this is an unmodified StikSound project package."
    },
    pt: {
      title: "O pacote .stiksound.zip é inválido ou contém caminhos inseguros.",
      action: "Verifique se é um projeto exportado pelo StikSound sem alterações."
    },
    fr: {
      title: "Le paquet .stiksound.zip est invalide ou contient des chemins non sécurisés.",
      action: "Assurez-vous qu'il s'agit d'un projet StikSound non modifié."
    },
    de: {
      title: "Das .stiksound.zip-Paket ist ungültig oder enthält unsichere Pfade.",
      action: "Stelle sicher, dass es ein unverändertes StikSound-Projektpaket ist."
    },
    it: {
      title: "Il pacchetto .stiksound.zip non è valido o contiene percorsi non sicuri.",
      action: "Verifica che sia un progetto StikSound non modificato."
    },
    ru: {
      title: "Пакет .stiksound.zip повреждён или содержит небезопасные пути.",
      action: "Убедитесь, что это неизменённый пакет проекта StikSound."
    },
    zh: {
      title: ".stiksound.zip 项目包无效或包含不安全的路径。",
      action: "请确认这是未经修改的 StikSound 项目包。"
    },
    ar: {
      title: "حزمة .stiksound.zip غير صالحة أو تحتوي على مسارات غير آمنة.",
      action: "تأكد من أنها حزمة مشروع StikSound أصلية غير معدّلة."
    }
  },
  "export-unsupported": {
    es: {
      title: "La exportación nativa directa a WhatsApp aún no está disponible.",
      action: "Este MP4 es un video. Enviarlo en un chat manda un video normal y no crea un sticker. En un Android o iPhone cuya cuenta ya tenga la función, guárdalo en la galería y usa Stickers → Crear → elegir el video → conservar el sonido original. No funciona en WhatsApp Desktop ni en WhatsApp Web. Si no aparece el botón de sonido, esa cuenta todavía no tiene la función."
    },
    en: {
      title: "Direct native WhatsApp sticker export is not supported yet.",
      action: "This MP4 is a video. Sending it in a chat sends a normal video and does not add a sticker. On an Android phone or iPhone whose account already has the feature, save it to the gallery, then use Stickers → Create → pick the video → keep the original sound. It does not work on WhatsApp Desktop or WhatsApp Web. If the sound button is missing, the account does not have the feature yet."
    },
    pt: {
      title: "A exportação nativa direta para o WhatsApp ainda não está disponível.",
      action: "Este MP4 é um vídeo. Enviá-lo no chat manda um vídeo normal e não cria uma figurinha. Em um Android ou iPhone cuja conta já tenha o recurso, salve-o na galeria e use Figurinhas → Criar → escolher o vídeo → manter o som original. Não funciona no WhatsApp Desktop nem no WhatsApp Web. Se o botão de som não aparecer, essa conta ainda não tem o recurso."
    },
    fr: {
      title: "L'export natif direct vers WhatsApp n'est pas encore disponible.",
      action: "Ce MP4 est une vidéo. L'envoyer dans une discussion envoie une vidéo normale et n'ajoute pas de sticker. Sur un Android ou un iPhone dont le compte a déjà la fonction, enregistrez-le dans la galerie, puis utilisez Stickers → Créer → choisir la vidéo → conserver le son d'origine. Cela ne fonctionne pas sur WhatsApp Desktop ni sur WhatsApp Web. Si le bouton de son n'apparaît pas, le compte n'a pas encore la fonction."
    },
    de: {
      title: "Der direkte native WhatsApp-Sticker-Export wird noch nicht unterstützt.",
      action: "Diese MP4 ist ein Video. Sie im Chat zu senden schickt ein normales Video und fügt keinen Sticker hinzu. Auf einem Android-Telefon oder iPhone, dessen Konto die Funktion schon hat, speichere sie in der Galerie und nutze Sticker → Erstellen → Video wählen → Originalton behalten. Auf WhatsApp Desktop und WhatsApp Web funktioniert das nicht. Fehlt die Ton-Schaltfläche, hat das Konto die Funktion noch nicht."
    },
    it: {
      title: "L'esportazione nativa diretta su WhatsApp non è ancora disponibile.",
      action: "Questo MP4 è un video. Inviarlo in una chat manda un video normale e non aggiunge uno sticker. Su un Android o iPhone il cui account ha già la funzione, salvalo in galleria e usa Sticker → Crea → scegli il video → conserva l'audio originale. Non funziona su WhatsApp Desktop né su WhatsApp Web. Se manca il pulsante del suono, l'account non ha ancora la funzione."
    },
    ru: {
      title: "Прямой нативный экспорт стикеров в WhatsApp пока не поддерживается.",
      action: "Этот MP4 — видео. Отправка в чат отправляет обычное видео и не добавляет стикер. На Android или iPhone, если у аккаунта уже есть функция, сохраните файл в галерею и выберите Стикеры → Создать → выбрать видео → оставить исходный звук. Это не работает в WhatsApp Desktop и WhatsApp Web. Если кнопки звука нет, у аккаунта функции ещё нет."
    },
    zh: {
      title: "暂不支持直接导出为 WhatsApp 原生有声贴纸。",
      action: "此 MP4 是视频。在聊天中发送会作为普通视频，不会添加为贴纸。若 Android 手机或 iPhone 的账号已有该功能，请先保存到相册，然后使用贴纸 → 创建 → 选择视频 → 保留原始声音。WhatsApp 桌面版和 WhatsApp Web 不支持。若没有声音按钮，说明该账号尚未获得此功能。"
    },
    ar: {
      title: "التصدير الأصلي المباشر كملصق واتساب غير مدعوم بعد.",
      action: "ملف MP4 هذا فيديو. إرساله في الدردشة يرسل فيديو عاديًا ولا يضيف ملصقًا. على أندرويد أو آيفون إذا كان الحساب يملك الميزة بالفعل، احفظه في المعرض ثم استخدم الملصقات ← إنشاء ← اختيار الفيديو ← الإبقاء على الصوت الأصلي. لا يعمل على واتساب للكمبيوتر ولا واتساب ويب. إذا لم يظهر زر الصوت، فالحساب لم يحصل على الميزة بعد."
    }
  },
  "microphone-denied": {
    es: {
      title: "StikSound no tiene permiso para usar el micrófono.",
      action: "Vuelve a pulsar Grabar y elige Permitir. Si lo denegaste para siempre, actívalo en Ajustes > Apps > StikSound > Permisos > Micrófono."
    },
    en: {
      title: "StikSound is not allowed to use the microphone.",
      action: "Tap Record again and choose Allow. If you denied it permanently, turn it on in Settings > Apps > StikSound > Permissions > Microphone."
    },
    pt: {
      title: "O StikSound não tem permissão para usar o microfone.",
      action: "Toque em Gravar novamente e escolha Permitir. Se negou permanentemente, ative em Configurações > Apps > StikSound > Permissões > Microfone."
    },
    fr: {
      title: "StikSound n'est pas autorisé à utiliser le microphone.",
      action: "Appuyez à nouveau sur Enregistrer et choisissez Autoriser. Si l'accès est bloqué, activez-le dans Réglages > Applications > StikSound > Autorisations > Microphone."
    },
    de: {
      title: "StikSound darf das Mikrofon nicht verwenden.",
      action: "Tippe erneut auf Aufnehmen und wähle Zulassen. Falls dauerhaft abgelehnt, aktiviere es unter Einstellungen > Apps > StikSound > Berechtigungen > Mikrofon."
    },
    it: {
      title: "StikSound non ha il permesso di usare il microfono.",
      action: "Tocca di nuovo Registra e scegli Consenti. Se lo hai negato in modo permanente, attivalo in Impostazioni > App > StikSound > Autorizzazioni > Microfono."
    },
    ru: {
      title: "У StikSound нет разрешения на использование микрофона.",
      action: "Нажмите «Запись» ещё раз и выберите «Разрешить». Если доступ запрещён навсегда, включите его в Настройки > Приложения > StikSound > Разрешения > Микрофон."
    },
    zh: {
      title: "StikSound 没有使用麦克风的权限。",
      action: "请再次点击“录音”并选择“允许”。若已永久拒绝，请在“设置 > 应用 > StikSound > 权限 > 麦克风”中开启。"
    },
    ar: {
      title: "لا يملك StikSound إذنًا لاستخدام الميكروفون.",
      action: "اضغط على تسجيل مرة أخرى واختر السماح. إذا رفضته بشكل دائم، ففعّله من الإعدادات > التطبيقات > StikSound > الأذونات > الميكروفون."
    }
  },
  "microphone-unavailable": {
    es: {
      title: "No se pudo grabar con el micrófono.",
      action: "Comprueba que ninguna otra app lo esté usando e inténtalo de nuevo, o elige un archivo de audio."
    },
    en: {
      title: "Could not record from the microphone.",
      action: "Make sure no other app is using it and try again, or pick an audio file."
    },
    pt: {
      title: "Não foi possível gravar com o microfone.",
      action: "Verifique se nenhum outro app está usando o microfone e tente novamente, ou escolha um arquivo de áudio."
    },
    fr: {
      title: "Impossible d'enregistrer avec le microphone.",
      action: "Vérifiez qu'aucune autre application ne l'utilise et réessayez, ou choisissez un fichier audio."
    },
    de: {
      title: "Aufnahme über das Mikrofon fehlgeschlagen.",
      action: "Stelle sicher, dass keine andere App das Mikrofon nutzt, und versuche es erneut oder wähle eine Audiodatei."
    },
    it: {
      title: "Impossibile registrare dal microfono.",
      action: "Assicurati che nessun'altra app lo stia usando e riprova, oppure scegli un file audio."
    },
    ru: {
      title: "Не удалось записать звук с микрофона.",
      action: "Убедитесь, что микрофон не занят другим приложением, и повторите попытку или выберите аудиофайл."
    },
    zh: {
      title: "无法通过麦克风录音。",
      action: "请确认没有其他应用正在占用麦克风后重试，或直接选择音频文件。"
    },
    ar: {
      title: "تعذر التسجيل من الميكروفون.",
      action: "تأكد من عدم استخدامه بواسطة تطبيق آخر وحاول مجددًا، أو اختر ملفًا صوتيًا."
    }
  },
  "camera-denied": {
    es: {
      title: "StikSound no tiene permiso para usar la cámara.",
      action: "Permite el acceso a la cámara en tu navegador o usa la cámara nativa / archivo local."
    },
    en: {
      title: "StikSound is not allowed to use the camera.",
      action: "Allow camera access in your browser settings, or use your device camera / local file."
    },
    pt: {
      title: "O StikSound não tem permissão para usar a câmera.",
      action: "Permita o acesso à câmera nas configurações do navegador ou use a câmera do dispositivo / arquivo local."
    },
    fr: {
      title: "StikSound n'est pas autorisé à utiliser la caméra.",
      action: "Autorisez l'accès à la caméra dans votre navigateur ou utilisez l'appareil photo / un fichier local."
    },
    de: {
      title: "StikSound darf die Kamera nicht verwenden.",
      action: "Erlaube den Kamerazugriff in den Browsereinstellungen oder nutze die Gerätekamera / eine lokale Datei."
    },
    it: {
      title: "StikSound non ha il permesso di usare la fotocamera.",
      action: "Consenti l'accesso alla fotocamera nel browser oppure usa la fotocamera del dispositivo / un file locale."
    },
    ru: {
      title: "У StikSound нет разрешения на использование камеры.",
      action: "Разрешите доступ к камере в настройках браузера или используйте камеру устройства / локальный файл."
    },
    zh: {
      title: "StikSound 没有使用相机的权限。",
      action: "请在浏览器设置中允许相机权限，或使用设备相机 / 本地文件。"
    },
    ar: {
      title: "لا يملك StikSound إذنًا لاستخدام الكاميرا.",
      action: "اسمح بالوصول إلى الكاميرا في إعدادات المتصفح، أو استخدم كاميرا الجهاز / ملفًا محليًا."
    }
  },
  "camera-unavailable": {
    es: {
      title: "No se pudo abrir la cámara.",
      action: "Comprueba que ninguna otra app la esté usando o usa el botón de cámara nativa / archivo local."
    },
    en: {
      title: "Could not open the camera.",
      action: "Make sure no other app is using it, or use the native camera / local file button."
    },
    pt: {
      title: "Não foi possível abrir a câmera.",
      action: "Verifique se nenhum outro app está usando a câmera ou use a câmera nativa / arquivo local."
    },
    fr: {
      title: "Impossible d'ouvrir la caméra.",
      action: "Vérifiez qu'aucune autre application ne l'utilise ou utilisez la caméra native / un fichier local."
    },
    de: {
      title: "Die Kamera konnte nicht geöffnet werden.",
      action: "Stelle sicher, dass keine andere App sie nutzt, oder verwende die native Kamera / eine lokale Datei."
    },
    it: {
      title: "Impossibile aprire la fotocamera.",
      action: "Assicurati che nessun'altra app la stia usando oppure usa la fotocamera nativa / un file locale."
    },
    ru: {
      title: "Не удалось открыть камеру.",
      action: "Убедитесь, что камера не занята другим приложением, или используйте системную камеру / локальный файл."
    },
    zh: {
      title: "无法打开相机。",
      action: "请确认没有其他应用正在占用相机，或改用系统相机 / 本地文件。"
    },
    ar: {
      title: "تعذر فتح الكاميرا.",
      action: "تأكد من عدم استخدامها بواسطة تطبيق آخر، أو استخدم كاميرا الجهاز / ملفًا محليًا."
    }
  }
};

export class StikSoundError extends Error {
  public readonly code: StikSoundErrorCode;
  public readonly detail?: string;

  constructor(code: StikSoundErrorCode, detail?: string) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = "StikSoundError";
    this.code = code;
    this.detail = detail;
  }

  public getLocalized(locale: LocaleCode): LocalizedErrorCopy {
    return ERROR_CATALOG[this.code][locale];
  }
}

export function formatError(err: unknown, locale: LocaleCode): LocalizedErrorCopy & { code: StikSoundErrorCode } {
  if (err instanceof StikSoundError) {
    return { code: err.code, ...err.getLocalized(locale) };
  }
  const rawMessage = typeof err === "string" ? err : err instanceof Error ? err.message : "";
  const prefix = rawMessage.split(":", 1)[0]?.trim() as StikSoundErrorCode | undefined;
  if (prefix && prefix in ERROR_CATALOG) {
    return { code: prefix, ...ERROR_CATALOG[prefix][locale] };
  }
  return {
    code: "encode-failed",
    ...ERROR_CATALOG["encode-failed"][locale]
  };
}
