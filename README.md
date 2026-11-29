# FightPass

O **FightPass** é uma plataforma acadêmica desenvolvida como Trabalho de Conclusão de Curso, voltada para a gestão de academias, alunos, aulas e check-ins em instituições de artes marciais.

A aplicação permite que alunos encontrem academias, realizem agendamentos de aulas, façam check-in por token ou QR Code e acompanhem suas informações dentro da plataforma. Também oferece recursos administrativos para gestores e instrutores acompanharem alunos, turmas, avaliações, planos e dados gerenciais.
## Tecnologias Utilizadas

O projeto foi desenvolvido utilizando as seguintes tecnologias:

* **HTML, CSS e JavaScript**: construção do frontend da aplicação.
* **Node.js**: ambiente de execução do backend.
* **Express.js**: framework utilizado para criação da API.
* **MySQL**: banco de dados relacional utilizado para armazenar as informações do sistema.
* **JWT**: autenticação de usuários por token.
* **npm**: gerenciamento de dependências.
* **Git e GitHub**: versionamento e hospedagem do código-fonte.
* **Vercel**: hospedagem do frontend.
* **Render**: hospedagem do backend (API).
* **Aiven**: banco de dados MySQL em nuvem.
* **Mercado Pago (Checkout Pro)**: pagamento online, quando ativado.
* **hCaptcha**: verificação "Sou humano" em cadastro, login e recuperação de senha.
* **Brevo**: envio de e-mails (código de verificação e recuperação de senha).

## Como Avaliar a Aplicação no Ar

1. Acesse https://fightpassfinal.vercel.app e clique em **Cadastrar**.
2. Cadastre-se com um e-mail seu. O sistema envia um **código de 6 dígitos** para esse e-mail (validade de 15 minutos), pelo Brevo. Digite o código para concluir o cadastro. Em cada novo login, um novo código é enviado.
3. Escolha o tipo de conta (aluno ou administrador de academia) para explorar os perfis.
4. Na primeira abertura, a API pode levar de 30 a 60 segundos para responder, porque a hospedagem gratuita do Render fica em repouso quando não é usada.
5. Os pagamentos são simulados (nenhum valor real é cobrado). As contas de demonstração da seção "Usuários de Demonstração" funcionam em instalação local, porque dependem de e-mails de teste.

## Aplicação no Ar

* Frontend (Vercel): https://fightpassfinal.vercel.app
* API (Render): URL pública configurada na variável `FIGHTPASS_API_BASE_URL` do frontend, terminando em `/api`.
* Banco de dados: MySQL no Aiven.

## Estrutura do Projeto

A estrutura principal do projeto está organizada da seguinte forma:

* `fightpass-frontend`: frontend estático em HTML, CSS e JavaScript integrado à API.
* `fightpass-backend`: API desenvolvida em Node.js com Express e banco MySQL.
* `docs`: pasta destinada à documentação do projeto.

## Pré-requisitos

Antes de executar o projeto, é necessário ter instalado na máquina:

* Node.js 22
* npm 10
* MySQL 8
* Git

## Instalação e Configuração

### 1. Clonar o repositório

```powershell
git clone https://github.com/erickrsantana/fightpass.git
cd fightpass
```

### 2. Configurar o banco de dados

Crie o banco de dados no MySQL:

```sql
CREATE DATABASE fightpass CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```

### 3. Configurar o backend

Entre na pasta do backend:

```powershell
cd fightpass-backend
```

Copie o arquivo de ambiente:

```powershell
Copy-Item .env.example .env   # Windows (PowerShell)
cp .env.example .env          # Linux ou macOS
```

Configure as variáveis de ambiente no arquivo `.env`:

```env
PORT=3000
NODE_ENV=development
APP_NAME=FightPass API
APP_URL=http://localhost:3000
FRONTEND_URL=http://localhost:5500
CORS_ORIGINS=http://localhost:5500

DB_HOST=127.0.0.1
DB_PORT=3306
DB_NAME=fightpass
DB_USER=root
DB_PASSWORD=
DB_SSL=false

JWT_SECRET=change-this-secret
JWT_EXPIRES_IN=8h

BREVO_API_KEY=
SMTP_HOST=smtp-relay.brevo.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=
SMTP_PASS=
EMAIL_FROM=FightPass <seu-email-verificado@exemplo.com>
PASSWORD_RESET_URL=http://127.0.0.1:5500/fightpass-frontend/redefinir-senha.html

HCAPTCHA_SITEKEY=
HCAPTCHA_SECRET=

PAYMENTS_MODE=simulation
MERCADOPAGO_ACCESS_TOKEN=
MERCADOPAGO_WEBHOOK_SECRET=
API_PUBLIC_URL=http://localhost:3000

CHECKIN_TOKEN_TTL_SECONDS=45
BOOKING_CANCELLATION_LIMIT_HOURS=2
```

Instale as dependências:

```powershell
npm install
```

Crie as tabelas do banco de dados:

```powershell
npm run migrate
```

Carregue os dados de demonstração:

```powershell
npm run seed
```

Execute a API:

```powershell
npm run dev
```

### 4. Testar a API

Após iniciar o backend, acesse a rota de teste de saúde da API:

```text
GET http://localhost:3000/api/health
```

Se a API estiver funcionando corretamente, o sistema deverá retornar uma resposta indicando que o serviço está ativo.

## Configuração do Frontend

Abra o arquivo principal do frontend:

```text
fightpass-frontend/index.html
```

O frontend consome a API em:

```text
http://localhost:3000/api
```

Caso seja necessário configurar manualmente a URL da API, utilize:

```javascript
localStorage.setItem("fightpass.apiBaseUrl", "http://localhost:3000/api")
```

## Deploy (Implantação)

O sistema roda em três serviços: banco no **Aiven**, API no **Render** e frontend na **Vercel**. A ordem abaixo deve ser seguida.

### 1. Banco de dados (Aiven)

1. Crie um serviço MySQL no Aiven e anote host, porta, nome do banco, usuário e senha.
2. Rode as migrações e, se quiser dados de demonstração, o seed, com as variáveis do banco configuradas (`DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` e `DB_SSL=true`):

```bash
cd fightpass-backend
npm install
npm run migrate
npm run seed
```

3. Para criar o administrador da plataforma, defina `ADMIN_EMAIL`, `ADMIN_PASSWORD` e `ADMIN_NAME` e rode:

```bash
node scripts/create-platform-admin.js
```

### 2. API (Render)

Crie um *Web Service* apontando para este repositório, com raiz em `fightpass-backend`, comando de build `npm install` e comando de início `npm start`. Configure as variáveis de ambiente:

| Variável | Para que serve |
| --- | --- |
| `NODE_ENV` | `production` |
| `JWT_SECRET` | segredo aleatório com pelo menos 32 caracteres (a API não sobe em produção sem ele) |
| `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_SSL` | conexão com o MySQL do Aiven (`DB_SSL=true`) |
| `CORS_ORIGINS` | endereço do frontend, por exemplo `https://fightpassfinal.vercel.app` |
| `FRONTEND_URL` | endereço do frontend (usado nos links dos e-mails) |
| `PASSWORD_RESET_URL` | endereço da página `redefinir-senha.html` publicada |
| `BREVO_API_KEY`, `EMAIL_FROM` | envio dos e-mails de verificação e de recuperação de senha |
| `HCAPTCHA_SITEKEY`, `HCAPTCHA_SECRET` | verificação "Sou humano" (ativa quando as duas existem) |
| `PAYMENTS_MODE` | `simulation` (pagamento fictício) ou `gateway` (Mercado Pago) |
| `MERCADOPAGO_ACCESS_TOKEN`, `MERCADOPAGO_WEBHOOK_SECRET`, `API_PUBLIC_URL` | usados só com `PAYMENTS_MODE=gateway`; `API_PUBLIC_URL` é a URL pública da API no Render |

Para conferir se a API subiu, acesse `https://SUA-API.onrender.com/api/health`.

### 3. Frontend (Vercel)

Importe o repositório na Vercel com a raiz na pasta do projeto (o `vercel.json` já define o build e a pasta de saída `fightpass-frontend/dist`) e configure a variável:

```text
FIGHTPASS_API_BASE_URL
```

Ela deve receber a URL pública da API no Render, terminando em `/api`, por exemplo `https://sua-api-fightpass.onrender.com/api`. O build falha na Vercel se ela não estiver definida. Os cabeçalhos de segurança do frontend (CSP, HSTS e outros) ficam em `fightpass-frontend/vercel.json`.

### 4. Pagamento online (opcional)

Com `PAYMENTS_MODE=simulation`, os pagamentos por Pix, boleto e cartão são fictícios. Para cobrar de verdade pelo Mercado Pago, use `PAYMENTS_MODE=gateway`, informe o token de acesso e cadastre no painel do Mercado Pago o webhook `https://SUA-API.onrender.com/api/payments/webhook/mercadopago` para o evento "Pagamentos". O cartão e o Pix são digitados na página do Mercado Pago e nunca passam pelo servidor do FightPass. O guia completo está em `docs/GUIA_SEGURANCA_PAGAMENTO_ACESSIBILIDADE.md`.

## Usuários de Demonstração

Após executar o comando de seed, os usuários abaixo estarão disponíveis para testes em instalação local (no ambiente publicado, o login exige o código enviado por e-mail).

Todos utilizam a senha:

```text
FightPass123
```

| Perfil                       | Email                                                   |
| ---------------------------- | ------------------------------------------------------- |
| Administrador da instituição | [contato@dojosakura.com](mailto:contato@dojosakura.com) |
| Instrutor                    | [carlos@dojosakura.com](mailto:carlos@dojosakura.com)   |
| Aluno                        | [joao@fightpass.com](mailto:joao@fightpass.com)         |

## Exemplos de Uso

A aplicação pode ser utilizada em diferentes fluxos, de acordo com o perfil do usuário.

### Cadastro e Login

O usuário pode criar uma conta informando nome, e-mail, senha e tipo de conta. Após o cadastro, é possível realizar login e acessar a área interna da plataforma.

Rotas principais:

```text
POST /api/auth/register
POST /api/auth/login
GET /api/auth/me
POST /api/auth/logout
```

### Busca de Academias

O aluno pode pesquisar academias por nome, modalidade ou localização. O sistema retorna instituições compatíveis com os filtros informados.

Rotas principais:

```text
GET /api/map/search
GET /api/institutions
GET /api/institutions/:id
```

### Agendamento de Aulas

O aluno pode visualizar turmas disponíveis e realizar o agendamento de uma aula. O sistema registra o agendamento e vincula a aula ao usuário.

Rotas principais:

```text
GET /api/classes
GET /api/classes/:id
POST /api/bookings
GET /api/bookings
DELETE /api/bookings/:id
```

### Check-in

O aluno pode realizar check-in utilizando um token ou QR Code válido. O sistema registra a presença do aluno na aula.

Rotas principais:

```text
POST /api/checkin/token
POST /api/checkin/confirm
GET /api/checkin/history
```

### Painel Administrativo

Gestores e instrutores podem acompanhar informações gerenciais, alunos, instituições, turmas, avaliações e dados de progresso.

Rotas principais:

```text
GET /api/dashboard/student
GET /api/dashboard/institution/:id
GET /api/institutions/:id/students
GET /api/students/:id/evaluations
GET /api/students/:id/profile
GET /api/students/:id/progress
```

## Rotas Principais da API

### Autenticação

```text
POST /api/auth/register
POST /api/auth/login
POST /api/auth/forgot-password
POST /api/auth/reset-password
GET /api/auth/me
POST /api/auth/logout
```

### Perfil

```text
GET /api/profile
PUT /api/profile
PUT /api/profile/password
```

### Catálogo

```text
GET /api/modalities
GET /api/map/search
GET /api/institutions
GET /api/institutions/:id
GET /api/institutions/:id/students
```

### Turmas

```text
GET /api/classes
GET /api/classes/:id
POST /api/classes
```

### Agendamentos

```text
GET /api/bookings
POST /api/bookings
POST /api/bookings/recurring
DELETE /api/bookings/:id
```

### Check-in

```text
POST /api/checkin/token
POST /api/checkin/confirm
GET /api/checkin/history
```

### Planos e Pagamentos

```text
GET /api/plans
GET /api/access/me
POST /api/payments/simulate
POST /api/payments/:id/confirm
GET /api/payments/mine
GET /api/payments/:id/receipt
POST /api/payments/webhook/mercadopago
```

### Avaliações

```text
GET /api/students/:id/evaluations
POST /api/students/:id/evaluations
GET /api/students/:id/profile
GET /api/students/:id/progress
```

### Dashboards

```text
GET /api/dashboard/student
GET /api/dashboard/institution/:id
```

## Recuperação de Senha

Os e-mails do sistema (recuperação de senha e código de verificação de 6 números enviado no cadastro e a cada login) são enviados pelo Brevo. Em hospedagem que bloqueia SMTP, como o plano gratuito do Render, use a chave de API (`BREVO_API_KEY`); em ambiente local, também funcionam as variáveis SMTP abaixo.

Exemplo com Brevo:

```env
SMTP_HOST=smtp-relay.brevo.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=
SMTP_PASS=
```

Também é necessário configurar a variável:

```env
PASSWORD_RESET_URL=http://127.0.0.1:5500/fightpass-frontend/redefinir-senha.html
```

Caso as credenciais SMTP estejam vazias, o token de recuperação ainda será salvo na tabela `password_reset_tokens`, porém o e-mail não será enviado.

## Contribuindo

Este projeto foi desenvolvido com finalidade acadêmica. Caso outras pessoas desejem contribuir, recomenda-se seguir os passos abaixo:

1. Criar uma branch para a alteração.
2. Realizar a implementação ou correção necessária.
3. Testar a funcionalidade localmente.
4. Registrar as alterações com commits claros.
5. Enviar a alteração para análise antes de integrar ao projeto principal.

Exemplo:

```powershell
git checkout -b minha-alteracao
git add .
git commit -m "Descrição da alteração realizada"
git push origin minha-alteracao
```

## Licença

Este projeto foi desenvolvido exclusivamente para fins acadêmicos, como parte de um Trabalho de Conclusão de Curso.

O uso, cópia, modificação ou distribuição do código deve respeitar as orientações da instituição de ensino e dos autores do projeto.
