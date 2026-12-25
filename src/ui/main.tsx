import { render } from 'preact'
import { App } from './app'
import './style.css'

// Offline use is a bonus: if the browser refuses it, the app still works online.
if (import.meta.env.PROD) navigator.serviceWorker?.register('./sw.js').catch(() => {})

render(<App />, document.getElementById('app')!)
