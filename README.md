# Calculadora científica

Calculadora científica web inspirada en la experiencia de la calculadora de Windows 11, con un diseño propio de estilo Fluent (no usa recursos ni marcas de Microsoft).

- **Frontend:** HTML, CSS y JavaScript sin dependencias.
- **Backend:** Python con **FastAPI**, servido con **Uvicorn**.
- **Evaluación segura:** las expresiones se analizan con un parser propio; nunca se usa `eval` ni `exec`.
- **Docker:** imagen lista para ejecutar en cualquier servidor.

![Vista general](docs/captura.png)

## Funciones

**Interfaz (UI/UX)**

- Modo científico completo: potencias, raíces, logaritmos, factorial, módulo, valor absoluto, notación exponencial, paréntesis y constantes π y e.
- Botón **2nd** para las funciones secundarias (x³, ∛x, ʸ√x, 2ˣ, logᵧx, eˣ).
- Menú **Trigonometría** (sin, cos, tan, sec, csc, cot) con inversas (2nd) e hiperbólicas (hyp).
- Menú **Función**: |x|, ⌊x⌋, ⌈x⌉, redondeo, nCr, nPr y número aleatorio.
- Unidad de ángulo **DEG / RAD / GRAD** y notación científica **F-E**.
- **Historial** y **memoria** (MC, MR, M+, M−, MS) guardados en el navegador; toca un elemento del historial para recuperarlo.
- **Tema claro y oscuro** (respeta la preferencia del sistema y recuerda tu elección).
- Diseño **responsivo**: en pantallas angostas el historial se abre como panel inferior.
- Accesible: etiquetas ARIA, foco visible, resultado anunciado por lectores de pantalla y respeto de "reducir movimiento".

**Atajos de teclado**

| Tecla | Acción |
| --- | --- |
| `0`–`9`, `.` o `,` | Números y punto decimal |
| `+` `-` `*` `/` `^` | Operadores |
| `(` `)` | Paréntesis |
| `Enter` o `=` | Calcular |
| `Backspace` | Borrar el último elemento |
| `Esc` o `Supr` | Borrar todo |
| `F9` | Cambiar signo |
| `!` / `%` | Factorial / porcentaje |
| `s` `o` `t` | sin, cos, tan |
| `l` / `n` | log / ln |
| `q` / `@` / `r` | x² / √x / 1/x |
| `p` / `e` | π / e |
| `Ctrl+M`, `Ctrl+R`, `Ctrl+P`, `Ctrl+Q`, `Ctrl+L` | MS, MR, M+, M−, MC |
| `Ctrl+Shift+D` | Borrar el historial |

## Ejecución local

Requisitos: Python 3.10 o superior.

```bash
python -m venv .venv
source .venv/bin/activate        # En Windows: .venv\Scripts\activate
pip install -r requirements.txt
uvicorn app.main:app --reload
```

Abre <http://localhost:8000> en tu navegador. La documentación interactiva de la API queda en <http://localhost:8000/docs>.

## Ejecución con Docker

```bash
docker build -t calculadora-cientifica .
docker run --rm -p 8000:8000 calculadora-cientifica
```

Luego abre <http://localhost:8000>. La imagen corre con un usuario sin privilegios e incluye un *healthcheck* sobre `/api/health`.

## API

| Método | Ruta | Descripción |
| --- | --- | --- |
| `GET` | `/api/health` | Estado del servicio |
| `POST` | `/api/evaluate` | Evalúa una expresión |
| `GET` | `/api/functions` | Lista funciones, constantes y operadores admitidos |

Ejemplo:

```bash
curl -X POST http://localhost:8000/api/evaluate \
  -H "Content-Type: application/json" \
  -d '{"expression": "sin(30) + 2^10", "angle_mode": "deg"}'
```

```json
{"expression": "sin(30) + 2^10", "result": 1024.5, "display": "1024.5", "angle_mode": "deg"}
```

Si la expresión no es válida, la API responde `400` con un mensaje en español:

```json
{"error": "No se puede dividir entre cero"}
```

**Sintaxis admitida**

- Operadores: `+ - * / ^` (también `× ÷ − **`), `!` (factorial), `%` (porcentaje), `mod`.
- Multiplicación implícita: `2pi`, `3(4+1)`.
- Constantes: `pi` (o `π`), `e`, `tau`.
- Funciones: `sin cos tan sec csc cot asin acos atan asec acsc acot sinh cosh tanh sech csch coth asinh acosh atanh sqrt cbrt root(x, n) exp log(x) log(x, base) ln log2 abs floor ceil round fact ncr(n, r) npr(n, r)`.
- `angle_mode`: `deg` (grados, predeterminado), `rad` o `grad`.

### ¿Por qué es segura?

`app/evaluator.py` convierte el texto en tokens con una expresión regular y lo evalúa con un parser descendente recursivo que solo reconoce los operadores, funciones y constantes de una lista blanca. Cualquier otro símbolo (comillas, corchetes, guiones bajos, nombres desconocidos) se rechaza. Además se limitan la longitud de la expresión (500 caracteres), la profundidad de anidación, el tamaño del factorial y de nCr/nPr, y se controlan los desbordamientos.

## Pruebas

```bash
pip install -r requirements-dev.txt
pytest
```

## Estructura

```
app/
  main.py          # API FastAPI y servidor de archivos estáticos
  evaluator.py     # Evaluador matemático seguro
  static/          # Interfaz: index.html, styles.css, app.js
tests/             # Pruebas del evaluador y de la API
Dockerfile
requirements.txt
```

## Licencia

Distribuido bajo la licencia incluida en [LICENSE](LICENSE).
