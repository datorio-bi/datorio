plugins {
    kotlin("jvm")
    kotlin("plugin.spring")
    // Not plugin.jpa: since Kotlin 2.4 it also opens the entity classes, Hibernate then makes the LAZY
    // associations really lazy, and with open-in-view off they fail outside a transaction
    kotlin("plugin.noarg")
    id("org.springframework.boot")
    id("io.spring.dependency-management")
}

java {
    sourceCompatibility = JavaVersion.VERSION_25
    targetCompatibility = JavaVersion.VERSION_25
}

kotlin {
    jvmToolchain(25)
    compilerOptions {
        freeCompilerArgs.addAll("-Xjsr305=strict")
    }
}

// The no-arg constructors plugin.jpa gave, the entity classes stay final as before
noArg {
    annotation("jakarta.persistence.Entity")
    annotation("jakarta.persistence.Embeddable")
    annotation("jakarta.persistence.MappedSuperclass")
}

dependencies {
    // ── Spring Boot Core ──
    implementation("org.springframework.boot:spring-boot-starter-webmvc")
    implementation("org.springframework.boot:spring-boot-starter-data-jpa")
    implementation("org.springframework.boot:spring-boot-starter-validation")
    implementation("org.springframework.boot:spring-boot-starter-actuator")
    implementation("io.micrometer:micrometer-registry-prometheus")
    implementation("org.springframework.boot:spring-boot-starter-security")

    // ── Kotlin ──
    implementation("tools.jackson.module:jackson-module-kotlin")
    implementation("org.jetbrains.kotlin:kotlin-reflect")

    // ── Database Drivers ──
    // PostgreSQL — as metadata store AND as user data source
    runtimeOnly("org.postgresql:postgresql")
    // ClickHouse JDBC driver v2 (com.clickhouse.jdbc.Driver of jdbc-v2). Not the "all" jar: Gradle takes the
    // modules from the POM anyway, so every class would be there twice, and the bundled copies are hidden
    // from a vulnerability check; this way HttpClient 5 and commons get the versions of Spring Boot
    runtimeOnly("com.clickhouse:clickhouse-jdbc:0.11.3") {
        // Benchmark modules the POM declares by mistake
        exclude(group = "org.openjdk.jmh")
    }

    // ── Connection Pooling ──
    implementation("com.zaxxer:HikariCP")

    // ── JWT ──
    implementation("io.jsonwebtoken:jjwt-api:0.13.0")
    runtimeOnly("io.jsonwebtoken:jjwt-impl:0.13.0")
    runtimeOnly("io.jsonwebtoken:jjwt-jackson:0.13.0")

    // ── JavaScript Scripting Engine (GraalJS) ──
    implementation("org.graalvm.polyglot:polyglot:25.0.5.1")
    implementation("org.graalvm.polyglot:js:25.0.5.1")

    // ── Export / Import ──
    implementation("org.apache.poi:poi-ooxml:5.5.1")  // Excel
    implementation("org.apache.commons:commons-csv:1.14.1")  // CSV/TSV parsing
    implementation("jakarta.mail:jakarta.mail-api")
    implementation("org.eclipse.angus:angus-mail")
    // PDF is generated client-side (html2canvas + jsPDF), no backend PDF library needed

    // ── Caching ──
    implementation("com.github.ben-manes.caffeine:caffeine")

    // ── API Documentation ──
    implementation("org.springdoc:springdoc-openapi-starter-webmvc-ui:3.2.1")

    // ── Database Migration ──
    implementation("org.springframework.boot:spring-boot-starter-flyway")
    implementation("org.flywaydb:flyway-database-postgresql")

    // ── Testing ──
    testImplementation("org.springframework.boot:spring-boot-starter-test")
    testImplementation("org.springframework.security:spring-security-test")
    // jdbc:tc:postgresql in src/test/resources/application.yml when SPRING_DATASOURCE_URL is not set
    testImplementation("org.testcontainers:testcontainers-postgresql")
    testImplementation("org.mockito.kotlin:mockito-kotlin:6.4.0")
}

// The version for GET /health; without the time the build stays up to date when nothing changed
springBoot {
    buildInfo {
        excludes.add("time")
    }
}

tasks.withType<Test> {
    useJUnitPlatform()
}

// Copy frontend build output into Spring Boot's static resources
tasks.named<org.springframework.boot.gradle.tasks.bundling.BootJar>("bootJar") {
    // GraalJS loads a native library; without this Java 24+ warns at startup and later releases block it
    manifest { attributes("Enable-Native-Access" to "ALL-UNNAMED") }
    // After Phase 6, uncomment to embed frontend:
    // from("../frontend/dist") { into("static") }
}
