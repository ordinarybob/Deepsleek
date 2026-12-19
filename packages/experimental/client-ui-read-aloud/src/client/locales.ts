/** Locale-owned copy for experimental read-aloud. */
import type {} from '@deepseek-ai/dsh-client-ui-slots/client'

/** Dictionary namespace for every read-aloud control. */
export const NS = 'read-aloud'

/** Chinese dictionary and key source. */
export const zh = {
  'read': '朗读',
  'stop': '停止朗读',
  'notice.no-text': '这条回复没有可朗读的文字',
  'notice.failed': '朗读中断，再次点击朗读按钮可继续',
  'notice.rate-limited': '语音合成请求过于频繁，稍后再次点击朗读按钮可继续',
  'notice.service-unavailable': '语音合成服务暂时不可用，稍后再次点击朗读按钮可继续',
  'notice.timeout': '语音合成超时，再次点击朗读按钮可继续',
  'notice.service-error': '语音合成出错，再次点击朗读按钮可继续',
  'notice.sign-in-required': '请为语音合成提供方配置凭据。',
  'notice.api-key-invalid': '语音合成提供方拒绝了 API 密钥。',
  'notice.quota-exceeded': '已达到语音合成配额。',
  'notice.text-rejected': '这段内容无法朗读',
  'settings.unavailable': '如需朗读回复，请安装语音合成提供方并在文本转语音设置中配置 defaultProvider。',
  'settings.usage': '朗读时会将回复逐段发送至已配置的提供方。停止播放后不会再发送后续段落。支持的语言与费用由提供方决定。',
  'settings.voice': '音色',
  'settings.sample': '试听',
  'settings.sampleStop': '停止试听',
  'settings.sampleLanguage': 'zh',
  'settings.voiceFailed': '音色没有保存，请稍后再试',
  'sample.unavailable': '试听失败，语音合成服务暂时不可用',
  'sample.credential': '请检查语音合成凭据与配额后重新试听。',
}

/** Every dictionary key. */
export type ReadAloudKey = keyof typeof zh

/** English dictionary with the same complete key set. */
export const en: Record<ReadAloudKey, string> = {
  'read': 'Read aloud',
  'stop': 'Stop reading',
  'notice.no-text': 'This reply has no text to read aloud',
  'notice.failed': 'Reading was interrupted. Select Read aloud again to continue',
  'notice.rate-limited': 'Too many speech synthesis requests. Select Read aloud again in a moment to continue',
  'notice.service-unavailable': 'Speech synthesis is unavailable right now. Select Read aloud again in a moment to continue',
  'notice.timeout': 'Speech synthesis timed out. Select Read aloud again to continue',
  'notice.service-error': 'Speech synthesis failed. Select Read aloud again to continue',
  'notice.sign-in-required': 'Set up credentials for your speech synthesis provider.',
  'notice.api-key-invalid': 'The speech synthesis provider rejected its API key.',
  'notice.quota-exceeded': 'The speech synthesis quota has been reached.',
  'notice.text-rejected': 'This content cannot be read aloud',
  'settings.unavailable': 'To read replies aloud, install a speech synthesis provider and set defaultProvider in Text to speech.',
  'settings.usage': 'Reading sends one segment of the reply at a time to your configured provider. Stopping playback prevents further submissions. Supported languages and fees depend on the provider.',
  'settings.voice': 'Voice',
  'settings.sample': 'Listen',
  'settings.sampleStop': 'Stop',
  'settings.sampleLanguage': 'en',
  'settings.voiceFailed': 'The voice was not saved. Try again in a moment',
  'sample.unavailable': 'The sample could not be played. Speech synthesis is unavailable right now',
  'sample.credential': 'Check the speech synthesis credentials and quota, then try the sample again.',
}

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** Experimental read-aloud control, notices, and bundle details. */
    'read-aloud': ReadAloudKey
  }
}

/** Japanese copy, checked against the English keys. */
export const ja = {
  'read': '読み上げ',
  'stop': '読み上げを停止',
  'notice.no-text': 'この返信には読み上げできるテキストがありません',
  'notice.failed': '読み上げが中断されました。もう一度読み上げボタンを押すと続きから再開します',
  'notice.rate-limited': '音声合成のリクエストが多すぎます。しばらくしてからもう一度読み上げボタンを押すと続きから再開します',
  'notice.service-unavailable': '音声合成サービスは現在利用できません。しばらくしてからもう一度読み上げボタンを押すと続きから再開します',
  'notice.timeout': '音声合成がタイムアウトしました。もう一度読み上げボタンを押すと続きから再開します',
  'notice.service-error': '音声合成でエラーが発生しました。もう一度読み上げボタンを押すと続きから再開します',
  'notice.sign-in-required': '音声合成プロバイダーの認証情報を設定してください。',
  'notice.api-key-invalid': '音声合成プロバイダーが API キーを拒否しました。',
  'notice.quota-exceeded': '音声合成の利用上限に達しました。',
  'notice.text-rejected': 'この内容は読み上げできません',
  'settings.unavailable': '読み上げには音声合成プロバイダーをインストールし、音声合成設定の defaultProvider に指定してください。',
  'settings.usage': '返信を一節ずつ設定したプロバイダーに送信します。再生を止めると以降の節は送信されません。対応言語と料金はプロバイダーによって異なります。',
  'settings.voice': '音声',
  'settings.sample': '試聴',
  'settings.sampleStop': '試聴を停止',
  'settings.sampleLanguage': 'ja',
  'settings.voiceFailed': '音声を保存できませんでした。しばらくしてからもう一度お試しください',
  'sample.unavailable': '試聴できませんでした。音声合成サービスは現在利用できません',
  'sample.credential': '音声合成の認証情報と利用上限を確認し、もう一度試聴してください。',
} satisfies Record<keyof typeof en, string>

/** Spanish copy, checked against the English keys. */
export const es = {
  'read': 'Leer en voz alta',
  'stop': 'Detener la lectura',
  'notice.no-text': 'Esta respuesta no tiene texto para leer en voz alta',
  'notice.failed': 'La lectura se interrumpió. Vuelve a pulsar Leer en voz alta para continuar',
  'notice.rate-limited': 'Demasiadas solicitudes de síntesis de voz. Vuelve a pulsar Leer en voz alta en un momento para continuar',
  'notice.service-unavailable': 'La síntesis de voz no está disponible ahora. Vuelve a pulsar Leer en voz alta en un momento para continuar',
  'notice.timeout': 'La síntesis de voz agotó el tiempo de espera. Vuelve a pulsar Leer en voz alta para continuar',
  'notice.service-error': 'La síntesis de voz falló. Vuelve a pulsar Leer en voz alta para continuar',
  'notice.sign-in-required': 'Configura las credenciales del proveedor de síntesis de voz.',
  'notice.api-key-invalid': 'El proveedor de síntesis de voz rechazó la clave de API.',
  'notice.quota-exceeded': 'Se ha alcanzado el límite de síntesis de voz.',
  'notice.text-rejected': 'Este contenido no se puede leer en voz alta',
  'settings.unavailable': 'Para leer respuestas en voz alta, instala un proveedor y configura defaultProvider en Texto a voz.',
  'settings.usage': 'La respuesta se envía por segmentos al proveedor configurado. Al detener la reproducción se dejan de enviar segmentos. Los idiomas y las tarifas dependen del proveedor.',
  'settings.voice': 'Voz',
  'settings.sample': 'Escuchar',
  'settings.sampleStop': 'Detener',
  'settings.sampleLanguage': 'en',
  'settings.voiceFailed': 'No se guardó la voz. Inténtalo de nuevo en un momento',
  'sample.unavailable': 'No se pudo reproducir la muestra. La síntesis de voz no está disponible en este momento',
  'sample.credential': 'Revisa las credenciales y la cuota de síntesis de voz antes de volver a probar la muestra.',
} satisfies Record<keyof typeof en, string>

/** French copy, checked against the English keys. */
export const fr = {
  'read': 'Lire à voix haute',
  'stop': 'Arrêter la lecture',
  'notice.no-text': 'Cette réponse ne contient aucun texte à lire à voix haute',
  'notice.failed': 'La lecture a été interrompue. Sélectionnez de nouveau Lire à voix haute pour continuer',
  'notice.rate-limited': 'Trop de demandes de synthèse vocale. Sélectionnez de nouveau Lire à voix haute dans un instant pour continuer',
  'notice.service-unavailable': 'La synthèse vocale est indisponible pour le moment. Sélectionnez de nouveau Lire à voix haute dans un instant pour continuer',
  'notice.timeout': 'La synthèse vocale a expiré. Sélectionnez de nouveau Lire à voix haute pour continuer',
  'notice.service-error': 'La synthèse vocale a échoué. Sélectionnez de nouveau Lire à voix haute pour continuer',
  'notice.sign-in-required': 'Configurez les identifiants du fournisseur de synthèse vocale.',
  'notice.api-key-invalid': 'Le fournisseur de synthèse vocale a refusé la clé API.',
  'notice.quota-exceeded': 'Le quota de synthèse vocale est atteint.',
  'notice.text-rejected': 'Ce contenu ne peut pas être lu à voix haute',
  'settings.unavailable': 'Pour lire les réponses à voix haute, installez un fournisseur et définissez defaultProvider dans les paramètres de synthèse vocale.',
  'settings.usage': 'La réponse est envoyée par segments au fournisseur configuré. Arrêter la lecture interrompt les envois suivants. Les langues et les tarifs dépendent du fournisseur.',
  'settings.voice': 'Voix',
  'settings.sample': 'Écouter',
  'settings.sampleStop': 'Arrêter',
  'settings.sampleLanguage': 'en',
  'settings.voiceFailed': 'La voix n’a pas été enregistrée. Réessayez dans un instant',
  'sample.unavailable': 'Impossible de lire l’extrait. La synthèse vocale est indisponible pour le moment',
  'sample.credential': 'Vérifiez les identifiants et le quota de synthèse vocale avant de réécouter cet extrait.',
} satisfies Record<keyof typeof en, string>

/** German copy, checked against the English keys. */
export const de = {
  'read': 'Vorlesen',
  'stop': 'Vorlesen beenden',
  'notice.no-text': 'Diese Antwort enthält keinen Text zum Vorlesen',
  'notice.failed': 'Das Vorlesen wurde unterbrochen. Wähle erneut Vorlesen, um fortzufahren',
  'notice.rate-limited': 'Zu viele Anfragen an die Sprachsynthese. Wähle gleich erneut Vorlesen, um fortzufahren',
  'notice.service-unavailable': 'Die Sprachsynthese ist derzeit nicht verfügbar. Wähle gleich erneut Vorlesen, um fortzufahren',
  'notice.timeout': 'Zeitüberschreitung bei der Sprachsynthese. Wähle erneut Vorlesen, um fortzufahren',
  'notice.service-error': 'Die Sprachsynthese ist fehlgeschlagen. Wähle erneut Vorlesen, um fortzufahren',
  'notice.sign-in-required': 'Richte die Zugangsdaten für die Sprachsynthese ein.',
  'notice.api-key-invalid': 'Der Sprachsyntheseanbieter hat den API-Schlüssel abgelehnt.',
  'notice.quota-exceeded': 'Das Kontingent für Sprachsynthese ist aufgebraucht.',
  'notice.text-rejected': 'Dieser Inhalt kann nicht vorgelesen werden',
  'settings.unavailable': 'Zum Vorlesen von Antworten installiere einen Anbieter und lege defaultProvider in den Sprachsyntheseeinstellungen fest.',
  'settings.usage': 'Die Antwort wird abschnittsweise an den eingestellten Anbieter gesendet. Nach dem Stoppen werden keine weiteren Abschnitte übermittelt. Sprachen und Kosten hängen vom Anbieter ab.',
  'settings.voice': 'Stimme',
  'settings.sample': 'Anhören',
  'settings.sampleStop': 'Stoppen',
  'settings.sampleLanguage': 'en',
  'settings.voiceFailed': 'Die Stimme wurde nicht gespeichert. Versuche es gleich noch einmal',
  'sample.unavailable': 'Die Hörprobe konnte nicht abgespielt werden. Die Sprachsynthese ist gerade nicht verfügbar',
  'sample.credential': 'Prüfe die Zugangsdaten und das Kontingent für Sprachsynthese und spiele die Hörprobe erneut ab.',
} satisfies Record<keyof typeof en, string>

/** Russian copy, checked against the English keys. */
export const ru = {
  'read': 'Прочитать вслух',
  'stop': 'Остановить чтение',
  'notice.no-text': 'В этом ответе нет текста для чтения вслух',
  'notice.failed': 'Чтение прервано. Нажмите «Прочитать вслух» ещё раз, чтобы продолжить',
  'notice.rate-limited': 'Слишком много запросов на синтез речи. Чуть позже нажмите «Прочитать вслух» ещё раз, чтобы продолжить',
  'notice.service-unavailable': 'Синтез речи сейчас недоступен. Чуть позже нажмите «Прочитать вслух» ещё раз, чтобы продолжить',
  'notice.timeout': 'Время ожидания синтеза речи истекло. Нажмите «Прочитать вслух» ещё раз, чтобы продолжить',
  'notice.service-error': 'Ошибка синтеза речи. Нажмите «Прочитать вслух» ещё раз, чтобы продолжить',
  'notice.sign-in-required': 'Настройте учётные данные для синтеза речи.',
  'notice.api-key-invalid': 'Провайдер синтеза речи отклонил ключ API.',
  'notice.quota-exceeded': 'Исчерпан лимит синтеза речи.',
  'notice.text-rejected': 'Это содержимое нельзя прочитать вслух',
  'settings.unavailable': 'Установите провайдер синтеза речи и укажите его в параметре defaultProvider в настройках синтеза речи.',
  'settings.usage': 'Ответ отправляется выбранному провайдеру по частям. После остановки воспроизведения новые части не отправляются. Языки и стоимость зависят от провайдера.',
  'settings.voice': 'Голос',
  'settings.sample': 'Прослушать',
  'settings.sampleStop': 'Остановить',
  'settings.sampleLanguage': 'en',
  'settings.voiceFailed': 'Голос не сохранён. Повторите попытку чуть позже',
  'sample.unavailable': 'Не удалось воспроизвести образец. Синтез речи сейчас недоступен',
  'sample.credential': 'Проверьте учётные данные и лимит синтеза речи, затем повторите прослушивание.',
} satisfies Record<keyof typeof en, string>

/** Portuguese copy, checked against the English keys. */
export const pt = {
  'read': 'Ler em voz alta',
  'stop': 'Parar a leitura',
  'notice.no-text': 'Esta resposta não tem texto para ler em voz alta',
  'notice.failed': 'A leitura foi interrompida. Selecione Ler em voz alta novamente para continuar',
  'notice.rate-limited': 'Demasiados pedidos de síntese de voz. Selecione Ler em voz alta novamente daqui a pouco para continuar',
  'notice.service-unavailable': 'A síntese de voz está indisponível neste momento. Selecione Ler em voz alta novamente daqui a pouco para continuar',
  'notice.timeout': 'A síntese de voz excedeu o tempo limite. Selecione Ler em voz alta novamente para continuar',
  'notice.service-error': 'A síntese de voz falhou. Selecione Ler em voz alta novamente para continuar',
  'notice.sign-in-required': 'Configure as credenciais do fornecedor de síntese de voz.',
  'notice.api-key-invalid': 'O fornecedor de síntese de voz rejeitou a chave de API.',
  'notice.quota-exceeded': 'A quota de síntese de voz foi atingida.',
  'notice.text-rejected': 'Este conteúdo não pode ser lido em voz alta',
  'settings.unavailable': 'Para ler respostas em voz alta, instale um fornecedor e configure defaultProvider nas definições de síntese de voz.',
  'settings.usage': 'A resposta é enviada em segmentos ao fornecedor configurado. Ao parar a reprodução, nenhum outro segmento é enviado. Os idiomas e os custos dependem do fornecedor.',
  'settings.voice': 'Voz',
  'settings.sample': 'Ouvir',
  'settings.sampleStop': 'Parar',
  'settings.sampleLanguage': 'en',
  'settings.voiceFailed': 'A voz não foi guardada. Tente novamente dentro de momentos',
  'sample.unavailable': 'Não foi possível reproduzir a amostra. A síntese de voz está indisponível neste momento',
  'sample.credential': 'Verifique as credenciais e a quota de síntese de voz e volte a ouvir a amostra.',
} satisfies Record<keyof typeof en, string>
