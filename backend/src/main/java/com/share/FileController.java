package com.share;

import java.io.IOException;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.time.*;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.InputStreamResource;
import org.springframework.http.*;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.*;
import org.springframework.web.server.ResponseStatusException;
import software.amazon.awssdk.auth.credentials.*;
import software.amazon.awssdk.core.checksums.*;
import software.amazon.awssdk.core.sync.RequestBody;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.*;
import software.amazon.awssdk.services.s3.model.*;

@RestController
@RequestMapping("/api/files")
@CrossOrigin(origins = "${app.origin}", exposedHeaders = "Content-Disposition")
public class FileController {
    private static final String ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    private static final Duration TTL = Duration.ofHours(24);
    // private static final long TOTAL_LIMIT = 8L * 1024 * 1024 * 1024;
    private static final long TOTAL_LIMIT = 1024L * 1024 * 1024;
    private final SecureRandom random = new SecureRandom();
    private final Map<String, Integer> hits = new ConcurrentHashMap<>();
    private final S3Client s3;
    private final String bucket;

    public FileController(
    @Value("${supabase.s3.endpoint}") String endpoint,
    @Value("${supabase.s3.region}") String region,
    @Value("${supabase.s3.access-key}") String key,
    @Value("${supabase.s3.secret-key}") String secret,
    @Value("${supabase.s3.bucket}") String bucket
) {
    this.bucket = bucket;

    this.s3 = S3Client.builder()
        .endpointOverride(URI.create(endpoint))
        .region(Region.of(region))
        .credentialsProvider(
            StaticCredentialsProvider.create(
                AwsBasicCredentials.create(key, secret)
            )
        )
        .serviceConfiguration(
            S3Configuration.builder()
                .pathStyleAccessEnabled(true)
                .chunkedEncodingEnabled(false)
                .build()
        )
        .requestChecksumCalculation(
            RequestChecksumCalculation.WHEN_REQUIRED
        )
        .responseChecksumValidation(
            ResponseChecksumValidation.WHEN_REQUIRED
        )
        .build();
}

    @PostMapping
    public Map<String, Object> upload(@RequestParam("file") MultipartFile file, HttpServletRequest req) throws IOException {
        limit(req);
        if (file.isEmpty()) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "The file is empty");
        long used = s3.listObjectsV2Paginator(b -> b.bucket(bucket)).contents().stream().mapToLong(S3Object::size).sum();
        if (used + file.getSize() > TOTAL_LIMIT)
            throw new ResponseStatusException(HttpStatus.INSUFFICIENT_STORAGE, "Storage is full, try later");
        String code = newCode();
        String name = Optional.ofNullable(file.getOriginalFilename()).orElse("file");
        String encoded = URLEncoder.encode(name, StandardCharsets.UTF_8);
        try (var in = file.getInputStream()) {
            s3.putObject(b -> b.bucket(bucket).key(code).metadata(Map.of("name", encoded)),
                         RequestBody.fromInputStream(in, file.getSize()));
        }
        return Map.of("code", code, "expiresAt", Instant.now().plus(TTL).toString());
    }

    @GetMapping("/{code}")
    public ResponseEntity<InputStreamResource> download(@PathVariable String code, HttpServletRequest req) {
        limit(req);
        String key = code.toUpperCase(Locale.ROOT);
        if (!key.matches("[A-Z2-9]{8}")) throw notFound();
        try {
            var object = s3.getObject(b -> b.bucket(bucket).key(key));
            var info = object.response();
            if (expired(info.lastModified())) {
                object.abort();
                s3.deleteObject(b -> b.bucket(bucket).key(key));
                throw notFound();
            }
            String name = URLDecoder.decode(info.metadata().getOrDefault("name", "file"), StandardCharsets.UTF_8);
            return ResponseEntity.ok()
                .contentType(MediaType.APPLICATION_OCTET_STREAM)
                .contentLength(info.contentLength())
                .header(HttpHeaders.CONTENT_DISPOSITION,
                        ContentDisposition.attachment().filename(name, StandardCharsets.UTF_8).build().toString())
                .body(new InputStreamResource(object));
        } catch (NoSuchKeyException e) {
            throw notFound();
        }
    }

    // Removes expired files every 10 minutes
    @Scheduled(fixedDelay = 600_000)
    public void cleanup() {
        s3.listObjectsV2Paginator(b -> b.bucket(bucket)).contents().forEach(o -> {
            if (expired(o.lastModified())) s3.deleteObject(b -> b.bucket(bucket).key(o.key()));
        });
    }

    // Max 20 requests per IP per minute, so codes cannot be guessed quickly
    @Scheduled(fixedRate = 60_000)
    public void resetLimits() { hits.clear(); }

    private void limit(HttpServletRequest req) {
        if (hits.merge(req.getRemoteAddr(), 1, Integer::sum) > 20)
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "Too many requests, wait a minute");
    }
    private boolean expired(Instant uploaded) { return Instant.now().isAfter(uploaded.plus(TTL)); }
    private String newCode() {
        var sb = new StringBuilder();
        for (int i = 0; i < 8; i++) sb.append(ALPHABET.charAt(random.nextInt(ALPHABET.length())));
        return sb.toString();
    }
    private ResponseStatusException notFound() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, "Wrong code or file expired");
    }
}
