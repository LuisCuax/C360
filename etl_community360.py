import hashlib
import json
import os
from datetime import datetime, timezone
import numpy as np
import pandas as pd
import firebase_admin
from firebase_admin import credentials, firestore

# Rutas de entrada y salida
RUTA_USUARIOS_CSV = "data/comunidad_virtual_usuarios.csv"
RUTA_INTERACCIONES_CSV = "data/comunidad_virtual_interacciones_1000.csv"
RUTA_CREDENCIALES_FIREBASE = os.getenv("FIREBASE_CREDENTIALS_PATH", "config/serviceAccountKey.json")
CARPETA_SALIDA = "output_depurado"


def inicializar_firestore(ruta_credenciales: str):
    if not firebase_admin._apps:
        cred = credentials.Certificate(ruta_credenciales)
        firebase_admin.initialize_app(cred)
    return firestore.client()


def parsear_fecha_utc(valor) -> str | None:
    if pd.isna(valor) or str(valor).strip() == "":
        return None
    dt = pd.to_datetime(str(valor).strip(), dayfirst=True, errors="coerce", utc=True)
    if pd.isna(dt):
        return None
    return dt.strftime("%Y-%m-%dT%H:%M:%SZ")


def normalizar_texto_categoria(valor) -> str | None:
    if pd.isna(valor):
        return None
    limpio = " ".join(str(valor).strip().lower().split())
    return limpio if limpio else None


def mapear_booleano(valor) -> bool:
    if isinstance(valor, bool):
        return valor
    texto = str(valor).strip().lower()
    return texto in {"1", "true", "si", "sí", "yes", "y"}


def ejecutar_etl():
    os.makedirs(CARPETA_SALIDA, exist_ok=True)
    ahora_utc = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    df_users = pd.read_csv(RUTA_USUARIOS_CSV)
    df_inter = pd.read_csv(RUTA_INTERACCIONES_CSV)

    # ---------------------------------------------------------
    # 1. ELIMINACIÓN DE DUPLICADOS
    # ---------------------------------------------------------
    antes_u = len(df_users)
    df_users = df_users.drop_duplicates(subset=["id_usuario"], keep="first")
    df_users = df_users.drop_duplicates(subset=["alias"], keep="first").copy()
    dup_users = antes_u - len(df_users)

    antes_i = len(df_inter)
    df_inter = df_inter.drop_duplicates(subset=["id_interaccion"], keep="first").copy()
    dup_inter = antes_i - len(df_inter)

    # ---------------------------------------------------------
    # 2. NORMALIZACIÓN DE VACÍOS Y NULOS
    # ---------------------------------------------------------
    cols_texto_inter = ["texto", "canal", "tipo", "tema", "dispositivo", "etiquetas"]
    for col in cols_texto_inter:
        if col in df_inter.columns:
            df_inter[col] = df_inter[col].replace({"": np.nan, "NA": np.nan, "null": np.nan, "None": np.nan})

    df_inter["reacciones_recibidas"] = pd.to_numeric(df_inter["reacciones_recibidas"], errors="coerce").fillna(0)

    # ---------------------------------------------------------
    # 3. ESTANDARIZACIÓN DE FECHAS, CATEGORÍAS Y MULTIVALUADOS
    # ---------------------------------------------------------
    df_users["fecha_ingreso"] = df_users["fecha_ingreso"].apply(parsear_fecha_utc)
    df_users["ultima_actividad"] = df_users["ultima_actividad"].apply(parsear_fecha_utc)
    df_users["estatus"] = df_users["estatus"].apply(normalizar_texto_categoria)

    for col in ["pais", "estado", "ciudad", "rango_edad", "especie_fursona", "interes_principal", "plataforma_principal"]:
        if col in df_users.columns:
            df_users[col] = df_users[col].apply(lambda x: str(x).strip() if pd.notna(x) and str(x).strip() != "" else None)

    df_inter["timestamp_utc"] = df_inter["timestamp"].apply(parsear_fecha_utc)
    for col in ["canal", "tipo", "tema", "dispositivo"]:
        if col in df_inter.columns:
            df_inter[col] = df_inter[col].apply(normalizar_texto_categoria)

    # Separación de etiquetas delimitadas por '|'
    def extraer_etiquetas(val):
        if pd.isna(val) or str(val).strip() == "":
            return []
        return [tag.strip().lower() for tag in str(val).split("|") if tag.strip()]

    df_inter["lista_etiquetas"] = df_inter["etiquetas"].apply(extraer_etiquetas)

    # ---------------------------------------------------------
    # 4. VALIDACIÓN ESTRICTA DE TIPOS Y OUTLIERS
    # ---------------------------------------------------------
    df_users["consentimiento_datos"] = df_users["consentimiento_datos"].apply(mapear_booleano)
    df_users["es_artista"] = df_users["es_artista"].apply(mapear_booleano)

    for col in ["mensajes_30d", "reacciones_30d", "eventos_asistidos", "comisiones_compradas"]:
        df_users[col] = pd.to_numeric(df_users[col], errors="coerce").fillna(0).astype(int).clip(lower=0)

    df_users["sentimiento_promedio"] = pd.to_numeric(df_users["sentimiento_promedio"], errors="coerce").fillna(0.0).clip(-1.0, 1.0)
    df_users["latitud"] = pd.to_numeric(df_users["latitud"], errors="coerce")
    df_users["longitud"] = pd.to_numeric(df_users["longitud"], errors="coerce")

    # Detección simple de outlier en actividad (p99 en mensajes_30d)
    umbral_outlier = df_users["mensajes_30d"].quantile(0.99)
    df_users["es_outlier_actividad"] = df_users["mensajes_30d"] > umbral_outlier

    # Validación de tipos en interacciones
    df_inter["sentimiento"] = pd.to_numeric(df_inter["sentimiento"], errors="coerce").fillna(0.0).clip(-1.0, 1.0)
    df_inter["reacciones_recibidas"] = df_inter["reacciones_recibidas"].astype(int).clip(lower=0)
    df_inter["texto"] = df_inter.apply(
        lambda r: None if (r.get("tipo") == "reaccion" and (pd.isna(r.get("texto")) or str(r.get("texto")).strip() == ""))
        else (str(r["texto"]).strip() if pd.notna(r.get("texto")) else None),
        axis=1,
    )

    # Filtrar filas con IDs obligatorios o timestamps inválidos
    usuarios_validos_df = df_users.dropna(subset=["id_usuario", "alias", "fecha_ingreso"]).copy()
    inter_con_formato_valido = df_inter.dropna(subset=["id_interaccion", "id_usuario", "timestamp_utc"]).copy()

    # ---------------------------------------------------------
    # 5. VERIFICACIÓN DE REFERENCIAS (HUÉRFANAS A CUARENTENA)
    # ---------------------------------------------------------
    ids_usuarios_validos = set(usuarios_validos_df["id_usuario"].unique())
    mask_referencia_valida = inter_con_formato_valido["id_usuario"].isin(ids_usuarios_validos)

    inter_validas_df = inter_con_formato_valido[mask_referencia_valida].copy()
    huerfanas_df = inter_con_formato_valido[~mask_referencia_valida].copy()

    # ---------------------------------------------------------
    # 6. PRIVACIDAD GEOGRÁFICA (consentimiento_datos == False)
    # ---------------------------------------------------------
    sin_consentimiento_mask = ~usuarios_validos_df["consentimiento_datos"]
    total_sin_consentimiento = int(sin_consentimiento_mask.sum())

    usuarios_validos_df.loc[sin_consentimiento_mask, ["pais", "estado", "ciudad", "zona_horaria", "latitud", "longitud"]] = None

    # ---------------------------------------------------------
    # CONSTRUCCIÓN DE COLECCIONES NORMALIZADAS (3FN)
    # ---------------------------------------------------------
    # Catálogo: ubicaciones (solo para usuarios con consentimiento y ubicación completa)
    ubicaciones_map = {}
    def asignar_ubicacion(row):
        if not row["consentimiento_datos"] or pd.isna(row["pais"]) or pd.isna(row["estado"]) or pd.isna(row["ciudad"]):
            return None
        zh = str(row["zona_horaria"]).strip() if pd.notna(row.get("zona_horaria")) else "UTC"
        clave = (row["pais"], row["estado"], row["ciudad"], zh)
        if clave not in ubicaciones_map:
            doc_id = "UBI_" + hashlib.md5("|".join(clave).encode("utf-8")).hexdigest()[:8].upper()
            ubicaciones_map[clave] = {
                "id_ubicacion": doc_id,
                "pais": row["pais"],
                "estado": row["estado"],
                "ciudad": row["ciudad"],
                "zona_horaria": zh,
            }
        return ubicaciones_map[clave]["id_ubicacion"]

    usuarios_validos_df["id_ubicacion"] = usuarios_validos_df.apply(asignar_ubicacion, axis=1)

    # Catálogos numéricos: canales, tipos_interaccion, temas, dispositivos
    def construir_catalogo_numerico(valores_series, prefijo_id):
        unicos = sorted([v for v in valores_series.dropna().unique() if str(v).strip() != ""])
        mapa_nombre_a_id = {nombre: idx + 1 for idx, nombre in enumerate(unicos)}
        docs = [{"id_" + prefijo_id: idx + 1, "nombre": nombre} for idx, nombre in enumerate(unicos)]
        return mapa_nombre_a_id, docs

    todos_canales = pd.concat([usuarios_validos_df["plataforma_principal"], inter_validas_df["canal"]], ignore_index=True)
    mapa_canal, docs_canales = construir_catalogo_numerico(todos_canales, "canal")
    mapa_tipo, docs_tipos = construir_catalogo_numerico(inter_validas_df["tipo"], "tipo")
    mapa_tema, docs_temas = construir_catalogo_numerico(inter_validas_df["tema"], "tema")
    mapa_disp, docs_dispositivos = construir_catalogo_numerico(inter_validas_df["dispositivo"], "dispositivo")

    usuarios_validos_df["id_canal_principal"] = usuarios_validos_df["plataforma_principal"].map(mapa_canal)
    inter_validas_df["id_canal"] = inter_validas_df["canal"].map(mapa_canal)
    inter_validas_df["id_tipo"] = inter_validas_df["tipo"].map(mapa_tipo)
    inter_validas_df["id_tema"] = inter_validas_df["tema"].map(mapa_tema)
    inter_validas_df["id_dispositivo"] = inter_validas_df["dispositivo"].map(mapa_disp)

    # Catálogo: etiquetas + Tabla puente: interaccion_etiqueta
    todas_etiquetas = sorted({tag for lista in inter_validas_df["lista_etiquetas"] for tag in lista})
    mapa_etiqueta = {}
    docs_etiquetas = []
    for idx, tag in enumerate(todas_etiquetas, start=1):
        etq_id = f"ETQ_{idx:03d}"
        mapa_etiqueta[tag] = etq_id
        docs_etiquetas.append({"id_etiqueta": etq_id, "nombre": tag})

    docs_puente = []
    for _, row in inter_validas_df.iterrows():
        id_inter = str(row["id_interaccion"]).strip()
        for tag in row["lista_etiquetas"]:
            etq_id = mapa_etiqueta[tag]
            id_doc = f"{id_inter}_{etq_id}"
            docs_puente.append({
                "id_doc": id_doc,
                "id_interaccion": id_inter,
                "id_etiqueta": etq_id,
            })

    # Preparar documentos finales de usuarios e interacciones
    cols_finales_usuarios = [
        "id_usuario", "alias", "fecha_ingreso", "id_ubicacion", "latitud", "longitud",
        "rango_edad", "especie_fursona", "interes_principal", "id_canal_principal",
        "es_artista", "mensajes_30d", "reacciones_30d", "eventos_asistidos",
        "comisiones_compradas", "sentimiento_promedio", "ultima_actividad",
        "estatus", "consentimiento_datos", "es_outlier_actividad"
    ]
    df_users_export = usuarios_validos_df[cols_finales_usuarios].copy()

    inter_validas_df["origen_carga"] = "etl"
    inter_validas_df["creado_en"] = ahora_utc
    inter_validas_df["actualizado_en"] = ahora_utc

    cols_finales_inter = [
        "id_interaccion", "id_usuario", "id_canal", "id_tipo", "id_tema", "id_dispositivo",
        "timestamp_utc", "texto", "sentimiento", "reacciones_recibidas",
        "origen_carga", "creado_en", "actualizado_en"
    ]
    df_inter_export = inter_validas_df[cols_finales_inter].copy()

    # ---------------------------------------------------------
    # 7. GENERACIÓN DE ARCHIVOS DEPURADOS EN LOCAL
    # ---------------------------------------------------------
    df_users_export.to_csv(f"{CARPETA_SALIDA}/usuarios_depurados.csv", index=False)
    df_inter_export.to_csv(f"{CARPETA_SALIDA}/interacciones_depuradas.csv", index=False)
    huerfanas_df.to_csv(f"{CARPETA_SALIDA}/interacciones_cuarentena.csv", index=False)
    pd.DataFrame(docs_puente).to_csv(f"{CARPETA_SALIDA}/interaccion_etiqueta_depurada.csv", index=False)

    resumen_auditoria = {
        "usuarios_originales": int(antes_u),
        "usuarios_duplicados_eliminados": int(dup_users),
        "usuarios_cargados": int(len(df_users_export)),
        "usuarios_sin_consentimiento_anonimizados": total_sin_consentimiento,
        "interacciones_originales": int(antes_i),
        "interacciones_duplicadas_eliminadas": int(dup_inter),
        "interacciones_huerfanas_cuarentena": int(len(huerfanas_df)),
        "interacciones_cargadas": int(len(df_inter_export)),
        "relaciones_etiqueta_cargadas": int(len(docs_puente)),
    }
    with open(f"{CARPETA_SALIDA}/auditoria_etl.json", "w", encoding="utf-8") as f:
        json.dump(resumen_auditoria, f, indent=2, ensure_ascii=False)

    # ---------------------------------------------------------
    # 8. CARGA EN CLOUD FIRESTORE (POR LOTES)
    # ---------------------------------------------------------
    db = inicializar_firestore(RUTA_CREDENCIALES_FIREBASE)

    def cargar_lotes(coleccion: str, registros: list[dict], campo_id: str):
        batch = db.batch()
        contador = 0
        for reg in registros:
            doc_id = str(reg[campo_id])
            # Reemplazar NaN por None para compatibilidad JSON/Firestore
            limpio = {k: (None if pd.isna(v) else v) if not isinstance(v, (list, dict)) else v for k, v in reg.items()}
            ref = db.collection(coleccion).document(doc_id)
            batch.set(ref, limpio)
            contador += 1
            if contador % 400 == 0:
                batch.commit()
                batch = db.batch()
        if contador % 400 != 0:
            batch.commit()
        print(f"Colección '{coleccion}': {contador} documentos cargados.")

    cargar_lotes("ubicaciones", list(ubicaciones_map.values()), "id_ubicacion")
    cargar_lotes("canales", docs_canales, "id_canal")
    cargar_lotes("tipos_interaccion", docs_tipos, "id_tipo")
    cargar_lotes("temas", docs_temas, "id_tema")
    cargar_lotes("dispositivos", docs_dispositivos, "id_dispositivo")
    cargar_lotes("etiquetas", docs_etiquetas, "id_etiqueta")
    cargar_lotes("usuarios", df_users_export.to_dict(orient="records"), "id_usuario")
    cargar_lotes("interacciones", df_inter_export.to_dict(orient="records"), "id_interaccion")
    if docs_puente:
        cargar_lotes("interaccion_etiqueta", docs_puente, "id_doc")

    print("\n=== RESUMEN DE AUDITORÍA ETL ===")
    for k, v in resumen_auditoria.items():
        print(f"{k}: {v}")


if __name__ == "__main__":
    ejecutar_etl()