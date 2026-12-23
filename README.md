# Drop24: share files with a code

## 1. Cloudflare R2
1. In the Cloudflare dashboard, create a private bucket, e.g. `drop24`.
2. Create an R2 API token with Object Read & Write on that bucket. Note the access key, secret and S3 endpoint.
3. Bucket settings > Object lifecycle rules: delete objects 1 day after upload (backup cleanup).

## 2. Run locally (Java 21, Maven, Node 20.19+ or 22.12+)
Set the variables, then start the backend:

    export R2_ENDPOINT=https://<account-id>.r2.cloudflarestorage.com
    export R2_ACCESS_KEY_ID=...
    export R2_SECRET_ACCESS_KEY=...
    export R2_BUCKET=drop24
    cd backend && mvn spring-boot:run

In a second terminal:

    cd frontend && npm install && npm run dev

Open http://localhost:5173

## 3. Deploy
- Backend: a Docker web service (e.g. Render), root folder `backend`. Add the four R2 variables and `APP_ORIGIN` (your frontend URL, no trailing slash).
- Frontend: Cloudflare Pages, root `frontend`, build `npm run build`, output `dist`, variable `VITE_API_URL` = backend URL.

## Notes
- Limit: 10 MB per file, about 8 GB total.
- Anyone with the code can download the file. Do not use it for sensitive documents.
- Never commit your R2 keys to Git.
