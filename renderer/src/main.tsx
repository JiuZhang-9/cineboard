import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './styles.css'
import './review.css'
import './board.css'
import './motion.css'

const initialTheme = localStorage.getItem('cineboard.theme.v1') === 'light' ? 'light' : 'dark'
document.documentElement.dataset.theme = initialTheme
document.documentElement.style.colorScheme = initialTheme

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
