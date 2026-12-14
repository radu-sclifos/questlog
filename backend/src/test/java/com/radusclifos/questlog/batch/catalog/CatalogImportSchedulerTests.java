package com.radusclifos.questlog.batch.catalog;

import org.junit.jupiter.api.Test;
import org.springframework.batch.core.BatchStatus;
import org.springframework.batch.core.job.JobExecution;
import org.springframework.boot.test.context.ConfigDataApplicationContextInitializer;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.scheduling.config.CronTask;
import org.springframework.scheduling.config.ScheduledTaskHolder;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.mockito.Mockito.*;

class CatalogImportSchedulerTests {

    private final CatalogImportLauncher launcher = mock(CatalogImportLauncher.class);

    private final CatalogImportProperties properties = new CatalogImportProperties(false, 2, 25);

    private ApplicationContextRunner context() {
        return new ApplicationContextRunner()
                .withInitializer(new ConfigDataApplicationContextInitializer())
                .withUserConfiguration(CatalogImportConfiguration.Scheduling.class)
                .withBean(CatalogImportLauncher.class, () -> launcher)
                .withBean(CatalogImportProperties.class, () -> properties);
    }

    @Test
    void schedulingRequiresExplicitOptIn() {
        context().run(ctx -> assertThat(ctx).doesNotHaveBean(CatalogImportScheduler.class));
        context().withPropertyValues("questlog.catalog-import.scheduled=false")
                .run(ctx -> assertThat(ctx).doesNotHaveBean(CatalogImportScheduler.class));
        context().withPropertyValues("questlog.catalog-import.scheduled=true")
                .run(ctx -> assertThat(ctx).hasSingleBean(CatalogImportScheduler.class));
    }

    @Test
    void registersWeeklyDefaultAndAcceptsCronOverride() {
        var scheduledContext = context().withPropertyValues("questlog.catalog-import.scheduled=true");
        scheduledContext.run(ctx -> assertThat(ctx.getBean(ScheduledTaskHolder.class).getScheduledTasks())
                .singleElement().satisfies(task -> assertThat(task.getTask())
                        .isInstanceOfSatisfying(CronTask.class,
                                cron -> assertThat(cron.getExpression()).isEqualTo("0 0 3 * * MON"))));
        scheduledContext.withPropertyValues("CATALOG_IMPORT_CRON=0 0 3 * * MON,THU")
                .run(ctx -> assertThat(ctx.getBean(ScheduledTaskHolder.class).getScheduledTasks())
                        .singleElement().satisfies(task -> assertThat(task.getTask())
                                .isInstanceOfSatisfying(CronTask.class,
                                        cron -> assertThat(cron.getExpression()).isEqualTo("0 0 3 * * MON,THU"))));
    }

    @Test
    void scheduledRunIgnoresTestPageLimit() throws Exception {
        var execution = mock(JobExecution.class);
        when(execution.getStatus()).thenReturn(BatchStatus.COMPLETED);
        when(launcher.start(25, 0)).thenReturn(execution);

        new CatalogImportScheduler(launcher, properties).synchronizeCatalog();

        verify(launcher).start(25, 0);
    }

    @Test
    void launcherFailureDoesNotEscapeScheduledInvocation() throws Exception {
        when(launcher.start(25, 0)).thenThrow(new IllegalStateException("Already running"));
        var scheduler = new CatalogImportScheduler(launcher, properties);

        assertDoesNotThrow(scheduler::synchronizeCatalog);
    }

}
