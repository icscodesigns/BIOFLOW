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
| `tools/` | Sincronizar versión, regenerar el SDK de Firebase incrustado y comprobar que no se sube ninguna credencial |
| `.githooks/pre-commit` | Bloquea un commit que lleve credenciales o datos |
| `INSTRUCCIONES.md` | Esta guía |

Al repositorio sólo van archivos funcionales. No se suben (están en `.gitignore`): tus datos (`bioflow-datos.json`, `*.bioflow`), la configuración del proyecto de Firebase, credenciales y claves (`.env`, `*.pem`, `*.key`, cuentas de servicio…), `Generar-BioFlow-instalador.bat`, `node_modules/`, `dist/`, `test-results/` y los registros.

Además, `tools/check-secrets.mjs` revisa cada subida en GitHub y, en tu equipo, cada commit (se activa solo con `npm install`). Si encuentra una clave de API, una clave privada, un token o tus datos, bloquea la subida.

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
7. **Limitar la clave de API (recomendado, unos 3 minutos).** La `apiKey` no da acceso a los datos, porque eso lo impiden las reglas y el cifrado. Aun así, conviene que sólo sirva para lo que usa BioFlow:
    1. Abrir <https://console.cloud.google.com/apis/credentials> con la misma cuenta de Google.
    2. En el selector de proyecto (arriba a la izquierda), elegir el proyecto creado. Su ID debe coincidir con el `projectId`.
    3. En *Claves de API*, pulsar *Mostrar clave* en *Browser key (auto created by Firebase)* y comprobar que coincide con la `apiKey`. Pulsar su nombre para editarla.
    4. *Restricciones de aplicaciones*: dejar **Ninguna**. Con *Sitios web*, la app de escritorio deja de funcionar.
    5. *Restricciones de API*: marcar **Restringir clave**, abrir *Seleccionar las APIs* y dejar marcadas sólo **Identity Toolkit API** (inicio de sesión y cuentas), **Token Service API** (mantener la sesión) y **Cloud Firestore API** (datos cifrados). Desmarcar cualquier otra que viniera marcada.
    6. Pulsar *Aceptar* y **Guardar**. Tarda unos 5 minutos en aplicarse. No borrar ni regenerar la clave.

    Si alguna de las tres no aparece, aún no está activada: revisar los pasos 2 y 4, o activarla en *APIs y servicios → Biblioteca*. Si al iniciar sesión sale «API key not valid» o «requests to this API are blocked», falta una de las tres.

## Paso 2 · Conectar cada equipo con Firebase

La configuración de Firebase no está en el código ni en GitHub. Se introduce en la app, una vez por equipo, y se guarda sólo en ese equipo:

1. En la app, ir a *Configuración → Cuenta y nube → Conectar*.
2. Pegar el bloque `firebaseConfig` completo del paso 1.6 y pulsar *Conectar*.
3. Para quitarla de un equipo: *Configuración → Cuenta y nube → Proyecto de Firebase → Quitar* (con la sesión cerrada).

No la pegues en el chat ni la guardes dentro de la carpeta del repositorio. Si la guardas en un archivo para llevarla a otro equipo, llámalo `firebase-config.json`: ese nombre está bloqueado para GitHub.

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
npm run test:config       # configuración de Firebase sólo en el equipo
npm run check:secrets     # que no haya credenciales ni datos en el repositorio
npm run test:electron     # app de escritorio
node tests/e2e/regression.mjs antes.html despues.html bioflow-datos.json   # comparar pantallas
```
