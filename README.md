# Villa Cottajolo

Le site propose des séjours d’une semaine, du samedi au samedi, pour un maximum de dix voyageurs. L’administration sous `/admin/` permet d’ouvrir les semaines, de saisir le prix et l’acompte, de traiter les demandes par virement et d’annuler une réservation. Le lien de suivi peut être copié depuis chaque réservation. Les voyageurs peuvent télécharger une confirmation avec les conditions acceptées.

## Essai local

```bash
npm ci
npm test
npm run dev
```

Ouvrir `http://127.0.0.1:4173/#reservation`. Le terminal affiche aussi l’adresse et le jeton de l’administration de démonstration. La base locale est en mémoire, avec des créneaux et des tarifs fictifs. Le simulateur carte ne crée aucun paiement.

## Hébergement

Utiliser un déploiement Netlify qui inclut les Functions, via le dépôt Git ou la CLI Netlify. Les fichiers publics sont assemblés dans `dist` avec `npm run build`. Le serveur, les migrations et le simulateur restent hors du répertoire public.

1. Préparer une base PostgreSQL. Sur Netlify Database, utiliser `NETLIFY_DB_URL`. Une autre base PostgreSQL peut être configurée via `DATABASE_URL`. Appliquer le schéma avec `node server/migrate.mjs` dans un environnement où la variable de connexion est disponible.
2. Configurer `VILLA_PUBLIC_URL` sur l’URL HTTPS du site et `VILLA_ADMIN_TOKEN` sur un jeton aléatoire d’au moins 32 caractères. Saisir les tarifs, les acomptes et les semaines dans l’administration.
3. Renseigner les textes réels `VILLA_BOOKING_TERMS` et `VILLA_PRIVACY_NOTICE`. La réservation s’ouvre quand ces deux textes sont configurés et qu’au moins un moyen de paiement est disponible. L’acceptation et les tarifs sont conservés avec la demande. Le prix saisi pour la semaine doit correspondre au montant affiché au voyageur et aux conditions de la villa.
4. Configurer `VILLA_TRANSFER_INSTRUCTIONS` côté serveur. Les instructions sont visibles sur le lien de suivi après acceptation de la demande. L’hôte communique le lien de suivi au voyageur puis confirme la réservation après réception de l’acompte.
5. Pour la carte, configurer `STRIPE_SECRET_KEY` et `STRIPE_WEBHOOK_SECRET` côté serveur. Enregistrer `/api/stripe/webhook` dans Stripe pour les événements `checkout.session.completed` et `checkout.session.expired`. Tester d’abord avec les clés de test. L’adresse de notification doit être joignable par Stripe. La protection de tout le site par un compte Netlify peut empêcher l’accès au webhook.
6. Vérifier depuis le site de recette la demande, le paiement de test, la disponibilité depuis un second navigateur et le téléchargement de la confirmation. Reporter dans le calendrier toutes les réservations déjà prises hors du site avant d’ouvrir les semaines en ligne.

Le paiement en ligne porte sur l’acompte. Le site affiche le solde restant. Une annulation dans l’administration libère la semaine et enregistre le nouveau statut. Le traitement d’un remboursement et l’encaissement du solde se font séparément. Après expiration d’une option virement, vérifier tout paiement tardif avant de proposer un autre séjour ou un remboursement.
