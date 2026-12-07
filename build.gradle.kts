plugins {
    kotlin("jvm") version "2.4.21" apply false
    kotlin("plugin.spring") version "2.4.21" apply false
    kotlin("plugin.noarg") version "2.4.21" apply false
    id("org.springframework.boot") version "4.2.0" apply false
    id("io.spring.dependency-management") version "1.1.7" apply false
}

allprojects {
    group = "com.datorio"
    version = "1.1.0"

    repositories {
        // A mirror of Maven Central instead of Central, when MAVEN_MIRROR is set (see settings.gradle.kts)
        val mavenMirror = System.getenv("MAVEN_MIRROR")?.takeIf { it.isNotBlank() }
        if (mavenMirror != null) maven(mavenMirror) else mavenCentral()
    }
}
