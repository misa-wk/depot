/* Einstellungen der OneDrive-Anbindung. Die Anwendungs-ID ist kein Geheimnis: Sie benennt nur die App, ein Zugriff geht erst nach Anmeldung.
   Leer = OneDrive noch nicht eingerichtet; dann speichert die App nur im Browser dieses Geräts. */
window.ONEDRIVE_CONFIG = {
  appId: 'd94719ea-9b9d-4d4a-9dcf-58a6b5b9d6cc',   // „Anwendungs-ID (Client)“ aus der App-Registrierung „Depot“ bei Microsoft (18.12.2026)
  anmeldung: 'https://login.microsoftonline.com/consumers/oauth2/v2.0/',   // nur private Microsoft-Konten
  graph: 'https://graph.microsoft.com/v1.0/me/drive/special/approot'       // nur der eigene App-Ordner im OneDrive (OneDrive\Apps\Depot)
};
