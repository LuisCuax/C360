require('dotenv').config();
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { databases, DATABASE_ID, Query } = require('../config/appwrite');

function parseArgs(argv) {
  const args = {};
  for (const arg of argv.slice(2)) {
    if (arg.startsWith('--')) {
      const eqIndex = arg.indexOf('=');
      if (eqIndex !== -1) {
        const key = arg.slice(2, eqIndex);
        const value = arg.slice(eqIndex + 1);
        args[key] = value;
      }
    }
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv);
  const correo = (args.correo || '').trim().toLowerCase();
  const nombre = (args.nombre || 'Administrador').trim();
  const password = args.password;
  const rol = (args.rol || 'superadmin').trim();

  if (!correo || !password) {
    console.error('Uso: npm run seed:admin -- --correo=admin@c360.com --nombre="Admin Principal" --password=TuPassword --rol=superadmin');
    process.exit(1);
  }

  const existing = await databases.listDocuments(DATABASE_ID, 'admin_usuarios', [
    Query.equal('correo', correo),
    Query.limit(1),
  ]);

  if (existing.total > 0) {
    console.log(`[Seed] Ya existe un administrador con el correo: ${correo}`);
    process.exit(0);
  }

  const id_admin = crypto.randomUUID();
  const password_hash = await bcrypt.hash(password, 12);
  const creado_en = new Date().toISOString();

  await databases.createDocument(DATABASE_ID, 'admin_usuarios', id_admin, {
    id_admin,
    correo,
    nombre,
    password_hash,
    rol,
    activo: true,
    creado_en,
  });

  console.log(`[Seed] Administrador creado exitosamente en Appwrite: ${correo} (id_admin: ${id_admin})`);
  process.exit(0);
}

main().catch((err) => {
  console.error('[Seed] Error creando administrador:', err);
  process.exit(1);
});
