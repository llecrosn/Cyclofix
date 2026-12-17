-- ATTENTION : jeu de données d'EXEMPLE, réservé au développement et aux essais.
-- Ne JAMAIS lancer ce script en production : il réinitialise le mot de passe
-- de alice@test.com et bob@test.com et ferme leurs sessions.

BEGIN;

INSERT INTO users (first_name, last_name, email, password_hash) VALUES
                                                                    ('Alice', 'Martin', 'alice@test.com', '$argon2id$v=19$m=19456,t=2,p=1$/NAxHhP87pwzq83t25gsgA$UzT531ECpIcCFFa59PfLViOa+m53kybAdxlCoHBlmEY'),
                                                                    ('Bob', 'Durand', 'bob@test.com', '$argon2id$v=19$m=19456,t=2,p=1$FFn99ujmpa+xXT16Aysy7g$ZZI5s1xLD3TrZU+eLhFRWlR4WY9sMOIsEi/IUxelF0k')
ON CONFLICT (email) DO UPDATE SET
                                  first_name = EXCLUDED.first_name,
                                  last_name = EXCLUDED.last_name,
                                  password_hash = EXCLUDED.password_hash;

DELETE FROM sessions
WHERE user_id IN (SELECT id FROM users WHERE email IN ('alice@test.com', 'bob@test.com'));

DELETE FROM password_reset_codes
WHERE user_id IN (SELECT id FROM users WHERE email IN ('alice@test.com', 'bob@test.com'));

COMMIT;