# Derez — GitHub & Render Hosting Guide (Simple Step-by-Step)

Is guide me step-by-step bataya gaya hai ki **ek hi GitHub repo** me pura project kaise dalna hai aur **Render** pe Backend + Frontend dono ko live kaise chalana hai.

---

## Step 1: GitHub pe ek Repo banao aur Code Push karo

1. GitHub kholo aur **New Repository** banao (maan lo naam rakha `derez`).
2. Apne project ke main folder (`The-Anti-Roadmap-main`) me terminal kholo aur ye commands chalao:

```bash
git init
git add .
git commit -m "Initial commit: Derez app"
git branch -M main
git remote add origin https://github.com/<TUMHARA_USERNAME>/derez.git
git push -u origin main
```

> **Note:** `.gitignore` pehle se set hai, toh tumhari `.env` files (API keys) GitHub pe **nahi** jayengi. Ye safe hai!

---

## Step 2: Render pe Deploy karo (2 Tarike hain)

Repo me **`render.yaml`** file daal di gayi hai, isliye **Tarika A (Blueprint)** sabse easy hai.

### Tarika A: Blueprint se (Sabse Easy — 1 Click)

1. [Render.com](https://render.com) pe login karo (GitHub se login kar lena).
2. Dashboard pe **New +** -> **Blueprint** pe click karo.
3. Apna GitHub repo (`derez`) select karo aur **Connect** dabao.
4. Render automatically `render.yaml` padh lega aur 2 services banayega:
   - `derez-api` (Backend)
   - `derez-frontend` (Frontend)
5. **Apply** dabao. Pehli baar deploy hone do (2-4 minute lagenge).

---

### Tarika B: Agar Manual banana ho (Bina Blueprint ke)

#### 1) Backend (`derez-api`)
- **New +** -> **Web Service** -> Repo select karo.
- **Name:** `derez-api`
- **Root Directory:** `backend`
- **Runtime:** `Python 3`
- **Build Command:** `pip install .`
- **Start Command:**
  ```bash
  gunicorn derez_api.main:app --bind 0.0.0.0:$PORT --workers 1 --threads 8 --timeout 300
  ```

#### 2) Frontend (`derez-frontend`)
- **New +** -> **Static Site** -> Same repo select karo.
- **Name:** `derez-frontend`
- **Root Directory:** `frontend`
- **Build Command:** `npm ci && npm run build`
- **Publish Directory:** `dist`
- **Redirects / Rewrites** tab me ek rule add karo (taaki page refresh pe 404 na aaye):
  - **Source:** `/*`
  - **Destination:** `/index.html`
  - **Action:** `Rewrite`

---

## Step 3: Environment Variables Set karo (Sabse Zaroori!)

Deploy hone ke baad dono services ko aapas me connect karne ke liye **Environment** tab me ye values daalni hain:

### 1) `derez-api` (Backend) ke Environment Variables:
Render -> `derez-api` -> **Environment** tab:

| Key | Value |
|---|---|
| `API_ENV` | `production` |
| `DJANGO_SETTINGS_MODULE` | `derez_api.django_settings` |
| `CORS_ALLOWED_ORIGINS` | `https://derez-frontend.onrender.com` *(apne frontend ka exact Render URL daalo)* |
| `GEMINI_API_KEY` | *(apna Gemini key, agar use kar rahe ho)* |
| `OPENAI_API_KEY` | *(apna OpenAI key, agar use kar rahe ho)* |
| `GROQ_API_KEY` | *(apna Groq key, agar use kar rahe ho)* |

*(Kam se kam ek AI API key zaroor daalna taaki AI features chalein.)*

### 2) `derez-frontend` (Frontend) ke Environment Variables:
Render -> `derez-frontend` -> **Environment** tab:

| Key | Value |
|---|---|
| `VITE_API_URL` | `https://derez-api.onrender.com` *(apne backend ka exact Render URL daalo, bina last `/` ke)* |

> **Important:** `VITE_API_URL` add karne ke baad `derez-frontend` me **Manual Deploy -> Clear build cache & deploy** zaroor karna, kyunki Vite build ke time hi `VITE_API_URL` ko code me bake karta hai.

---

## Step 4: Check karo ki sab chal raha hai

1. Backend check: Browser me kholo `https://derez-api.onrender.com/health`
   - Output aana chahiye: `{"status":"ok","service":"derez-api","version":"0.1.0"}`
2. Frontend check: Browser me kholo `https://derez-frontend.onrender.com`
   - App load hogi aur backend se connect ho jayegi!

*(Free tier pe Render 15 min inactivity ke baad backend ko sleep kar deta hai, toh pehli request me 30-50 second lag sakte hain — uske baad fast chalega.)*
