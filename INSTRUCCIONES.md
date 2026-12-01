# BioFlow · instalable, nube cifrada y modo invitado

Versión 3.9. Esta guía resume lo que tienes que hacer tú. La versión completa y comentada está en el documento compartido del proyecto.

## Qué hay en esta carpeta

| Archivo | Para qué sirve |
| --- | --- |
| `bioflow.html` | La aplicación (todo el código de la interfaz) |
| `main.js`, `preload.js`, `report-assets.js` | La app de escritorio (Electron) |
| `package.json`, `package-lock.json` | Dependencias, instalador y comandos `npm run …` |
| `build/icon.png`, `favicon.png`, `favicon.svg` | Iconos |
| `firestore.rules` | Reglas de seguridad para pegar en Firebase (paso 1.5) |
| `firebase.json` | Configuración de los emuladores para las pruebas |
| `.github/workflows/build.yml` | Pruebas, instalador y publicación automática en GitHub |
| `tests/` | Simulaciones (reglas, nube, modo invitado, escritorio, regresión) |
| `tools/` | Sincronizar versión y regenerar el SDK de Firebase incrustado |
| `INSTRUCCIONES.md` | Esta guía |

No se suben a GitHub (están en `.gitignore`): `bioflow-datos.json`, `Generar-BioFlow-instalador.bat`, `node_modules/`, `dist/`, `test-results/` y los registros. El repositorio no contiene datos, contraseñas ni claves.

## Paso 1 · Crear el proyecto de Firebase (unos 15 minutos)

En <https://console.firebase.google.com>, plan gratuito (Spark).

1. **Crear un proyecto**, por ejemplo `bioflow-lab`, sin Google Analytics.
2. **Authentication → Comenzar → Método de acceso → Correo electrónico/contraseña**: activar el primer interruptor, dejar apagado *Vínculo del correo electrónico*.
3. **Authentication → Configuración**:
    - *Acciones del usuario*: dejar activada la *Protección contra la enumeración de correos*.
    - *Política de contraseñas*: activarla, longitud mínima 10, modo *Exigir*.
    - *Plantillas*: idioma de la plantilla en español.
4. **Firestore Database → Crear base de datos**: edición *Standard*, ubicación `eur3 (europe-west)`, *modo de producción*.
5. **Firestore → Reglas**: borrar lo que haya, pegar el contenido completo de `firestore.rules` (de esta carpeta) y pulsar *Publicar*.
6. **Configuración del proyecto → Tus apps → `</>`**: apodo `BioFlow`, sin Hosting. Copiar el bloque `firebaseConfig`.
7. **Recomendado.** En Google Cloud → APIs y servicios → Credenciales, abrir *Browser key (auto created by Firebase)*, ir a *Restringir clave* y marcar sólo *Identity Toolkit API*, *Token Service API* y *Cloud Firestore API*. No poner restricción por sitio web.

## Paso 2 · Pasar la configuración

Pegar el `firebaseConfig` en el hilo del proyecto. Se pone en la constante `FIREBASE_CONFIG` de `bioflow.html`.

Esa configuración no es secreta: sólo identifica el proyecto, y la protección está en las reglas y en el cifrado. Google la publica en cada web que usa Firebase.

## Paso 3 · Instalar la app (una vez por equipo)

Cuando la versión esté en `main`, GitHub compila el instalador y lo publica en *Releases* (<https://github.com/icscodesigns/BIOFLOW/releases>) en unos 15 minutos.

1. Ejecutar `BioFlow-Setup-X.Y.0.exe`. No pide administrador: se instala en `%LOCALAPPDATA%\Programs`.
2. Si sale «Windows protegió su PC», pulsar *Más información → Ejecutar de todas formas*. Sale porque el instalador no está firmado, y sólo en la primera instalación.
3. Una instalación anterior se sustituye en el mismo sitio y los datos se conservan.

Después la app se actualiza sola desde GitHub: lo mira al abrirse y cada 12 horas, descarga sólo los cambios y los aplica al reiniciar.

Para compilar el instalador en este equipo (opcional):

```
npm install
npm run dist
```

El instalador queda en `dist\`. Sustituye a `Generar-BioFlow-instalador.bat`.

## Paso 4 · Crear la cuenta

En la app, ir a *Configuración → Cuenta y nube → Iniciar sesión → Crear cuenta*:

1. Elegir correo y contraseña (mínimo 10 caracteres).
2. Abrir el enlace de verificación del correo y pulsar *Ya lo he verificado*.
3. Elegir una **clave de cifrado** de al menos 12 caracteres, distinta de la contraseña.
4. Guardar fuera del ordenador la **clave de recuperación**, que sólo se muestra una vez.

## Modo invitado

Se activa en *Configuración → Cuenta y nube → Entrar como invitado*.

- Empieza vacío y no toca tus datos. Todo se borra al cerrar.
- Al cerrar la app de escritorio, se sugiere exportar los datos (en JSON o en copia cifrada).

## Simulaciones

Requieren Node 22 y Java 21 (para los emuladores de Firebase).

```
npm install
npm run test:rules        # reglas de seguridad
npm run test:e2e          # nube cifrada de extremo a extremo
npm run test:guest        # modo invitado
npm run test:electron     # app de escritorio
node tests/e2e/regression.mjs antes.html despues.html bioflow-datos.json   # comparar pantallas
```
