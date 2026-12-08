// Tout ce qui changerait pour une autre installation (un collège, par exemple).
const e = process.env;
export const config = {
  port: Number(e.PORT || 3000),
  base: e.DATABASE_URL,
  // Certificat de l'autorité qui signe la base. Par défaut, l'emplacement utilisé par Scalingo.
  certificatBase: e.DATABASE_CA || '/usr/share/ca-certificates/Scalingo/scalingo-database.pem',
  production: e.NODE_ENV === 'production',
  marque: e.MARQUE || 'Alpha Omega Cours',
  responsable: e.RESPONSABLE || '[responsable du traitement à compléter]',
  contact: e.CONTACT || '[adresse de contact à compléter]',
  hebergeur: e.HEBERGEUR || 'Scalingo, en France',
  joursEffacement: Number(e.JOURS_EFFACEMENT || 30),
  // Sert à créer (ou récupérer) le compte professeur. À retirer ensuite.
  codeInstallation: e.CODE_INSTALLATION || '',
  // Tant que ce n'est pas « oui », un bandeau rappelle : élèves fictifs uniquement.
  ouvert: e.OUVERT_AU_PUBLIC === 'oui',
  versionTexte: 'projet-1',
};
