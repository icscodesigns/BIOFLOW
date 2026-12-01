# SmartFlow · instalable, nube cifrada y modo invitado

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
| `tools/` | Sincronizar versión, regenerar el SDK de Firebase incrustado y comprobar que no se sube ninguna credencial |
| `.githooks/pre-commit` | Bloquea un commit que lleve claves de acceso o datos |
| `docs/INSTRUCCIONES.md` | Esta guía (`docs/build-log.txt` es el registro de una compilación anterior) |
| `datos/` | Tus datos y copias (`bioflow-datos.json`, versiones anteriores). Nunca se sube a GitHub |

Nunca se suben códigos con los que otra persona pueda entrar en la base de datos, ni tus datos. Están en `.gitignore`: `datos/`, `bioflow-datos.json`, `*.bioflow`, claves privadas y de cuentas de servicio (`*.pem`, `*.key`, `*service-account*.json`…), `.env`, `Generar-BioFlow-instalador.bat`, `node_modules/`, `dist/`, `test-results/` y los registros.

Además, `tools/check-secrets.mjs` revisa cada subida en GitHub y, en tu equipo, cada commit (se activa solo con `npm install`). Si encuentra una clave privada, una cuenta de servicio, un token o tus datos, bloquea la subida.

La configuración web de Firebase (`firebaseConfig`) sí va en `bioflow.html`. No es un código de seguridad: sólo dice a qué proyecto conectarse, y Google la publica en cada web que usa Firebase. Los datos los protegen las reglas, el correo verificado y el cifrado.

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
6. **Configuración del proyecto → Tus apps → `</>`**: apodo `SmartFlow`, sin Hosting. Copiar el bloque `firebaseConfig`.
7. **Limitar la clave de API (recomendado, unos 3 minutos).** La `apiKey` no da acceso a los datos, porque eso lo impiden las reglas y el cifrado. Aun así, conviene que sólo sirva para lo que usa SmartFlow:
    1. Abrir <https://console.cloud.google.com/apis/credentials> con la misma cuenta de Google.
    2. En el selector de proyecto (arriba a la izquierda), elegir el proyecto creado. Su ID debe coincidir con el `projectId`.
    3. En *Claves de API*, pulsar *Mostrar clave* en *Browser key (auto created by Firebase)* y comprobar que coincide con la `apiKey`. Pulsar su nombre para editarla.
    4. *Restricciones de aplicaciones*: dejar **Ninguna**. Con *Sitios web*, la app de escritorio deja de funcionar.
    5. *Restricciones de API*: marcar **Restringir clave**, abrir *Seleccionar las APIs* y dejar marcadas sólo **Identity Toolkit API** (inicio de sesión y cuentas), **Token Service API** (mantener la sesión) y **Cloud Firestore API** (datos cifrados). Desmarcar cualquier otra que viniera marcada.
    6. Pulsar *Aceptar* y **Guardar**. Tarda unos 5 minutos en aplicarse. No borrar ni regenerar la clave.

    Si alguna de las tres no aparece, aún no está activada: revisar los pasos 2 y 4, o activarla en *APIs y servicios → Biblioteca*. Si al iniciar sesión sale «API key not valid» o «requests to this API are blocked», falta una de las tres.

## Paso 2 · Pasar la configuración

Pegar en el hilo del proyecto el bloque `firebaseConfig` del paso 6. Se incluye en la app y, con la siguiente actualización, todas las copias quedan conectadas sin hacer nada en ningún equipo.

Si quieres probar antes de esa actualización, en la app ve a *Configuración → Cuenta y nube → Conectar* y pega el bloque (se conecta sola al pegarlo) o elige un archivo que lo contenga. Eso se guarda sólo en ese equipo.

Lo que nunca hay que compartir: tu contraseña, tu clave de cifrado, tu clave de recuperación y cualquier «clave privada» o «cuenta de servicio» que descargues de Google Cloud.

## Paso 3 · Instalar la app (una vez por equipo)

Cuando la versión esté en `main`, GitHub compila el instalador y lo publica en *Releases* (<https://github.com/icscodesigns/BIOFLOW/releases>) en unos 15 minutos.

1. Ejecutar `SmartFlow-Setup-X.Y.0.exe`. No pide administrador: se instala en `%LOCALAPPDATA%\Programs`.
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
npm run test:config       # conectar con Firebase desde la app
npm run check:secrets     # que no haya claves de acceso ni datos en el repositorio
npm run test:electron     # app de escritorio
node tests/e2e/regression.mjs antes.html despues.html datos/bioflow-datos.json   # comparar pantallas
```
