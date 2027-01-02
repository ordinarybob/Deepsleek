/** Real API tests need an explicit destination as well as a credential. */
export const liveModelConfigured = Boolean(process.env.DEEPSEEK_API_KEY?.trim() && process.env.DEEPSEEK_BASE_URL?.trim())

/** Exercise offline model discovery without inheriting a live route from the developer. */
export const keylessModelEnv = { DEEPSEEK_API_KEY: 'sk-dummy-for-boot', DEEPSEEK_BASE_URL: undefined }
