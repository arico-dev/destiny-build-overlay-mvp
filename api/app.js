// Entrada serverless para Vercel: reutiliza el handler completo de server.mjs.
// Los estáticos los sirve el CDN de Vercel; /api/*, /Platform/* y /common/*
// llegan aquí vía rewrites de vercel.json.
import handler from '../server.mjs';

export default handler;
